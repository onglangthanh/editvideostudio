import React, { useEffect, useMemo, useState } from 'react';
import {
  subscribeMotionTemplates,
} from '../motion-studio/motionTemplateRepository';
import { subscribeMotionTitleRepository } from '../motion-title-studio/motionTitleRepository';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import {
  AlertTriangle,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileUp,
  Film,
  FolderOpen,
  Layers,
  Loader2,
  Music,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Sliders,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { renderLutThumbnailDataUrl } from '../color-engine/lutPresets';
import { ExportResolutionPreset } from '../render-engine/types';
import { MiniTitleTemplateCanvas } from '../template-studio/simple-editor/MiniTitleTemplateCanvas';
import { TransitionSettingsEditor } from '../transitions/TransitionSettingsEditor';
import {
  AspectRatio,
  MediaAsset,
  OverlayBlendMode,
  TitleAnimationPresetId,
} from '../types/studio';
import {
  BatchPresetTemplate,
  BrandAssetItem,
  CubeLutAsset,
  RhythmProfileItem,
  TitleDesignTemplate,
} from '../types/template';
import { TITLE_ANIMATION_PRESETS } from '../utils/titleAnimationEngine';
import { generateId } from '../utils/timecode';
import { formatDurationMMSS } from './smartMusicTrim';
import {
  BatchFeasibilityReport,
  BatchIntroOutroOption,
  BatchLutApplyScope,
  BatchLutMode,
  BatchLutOption,
  BatchMusicEndMode,
  BatchMusicOption,
  BatchMusicStartAnchor,
  BatchOverlayEndMode,
  BatchOverlayMode,
  BatchOverlayOption,
  BatchOverlayTimingMode,
  BatchPerVideoTitleOverride,
  BatchPlanItem,
  BatchRhythmConfig,
  BatchSlotSourceScope,
  BatchTitleMode,
  ParsedBatchProfile,
  isBatchStandardProfile,
} from './batchRhythmEngine';
import { RhythmParseResult } from './syncPlanner';

export type BatchPackagingTabKey =
  | 'intro'
  | 'outro'
  | 'music'
  | 'title'
  | 'overlay'
  | 'lut'
  | 'transition';

export type BatchDriveSlotKey = 'intro' | 'outro' | 'music' | 'overlay' | 'lut';

const OVERLAY_BLEND_MODES: Array<{ value: OverlayBlendMode; label: string }> = [
  { value: 'source-over', label: 'Mặc định (Alpha / Trong suốt)' },
  { value: 'screen', label: 'Screen (Lọc nền đen)' },
  { value: 'lighten', label: 'Lighten (Sáng nhẹ)' },
  { value: 'overlay', label: 'Overlay (Tương phản)' },
  { value: 'soft-light', label: 'Soft Light (Ánh sáng dịu)' },
  { value: 'multiply', label: 'Multiply (Khử trắng)' },
];

const CollapsibleBlock: React.FC<{
  title: string;
  badge?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, badge, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-white/[0.07]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] cursor-pointer"
      >
        <span className="text-[11px] font-semibold text-zinc-200 truncate">{title}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {badge && (
            <span className="font-mono-tabular text-[10px] text-[#E4B872]">{badge}</span>
          )}
          {open ? (
            <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
          )}
        </div>
      </button>
      {open && <div className="px-3 pb-3 space-y-2.5">{children}</div>}
    </div>
  );
};

interface BatchRhythmConfigPanelProps {
  config: BatchRhythmConfig;
  setConfig: React.Dispatch<React.SetStateAction<BatchRhythmConfig>>;
  isRunningBatch: boolean;
  isAdminLoggedIn: boolean;
  feasibility: BatchFeasibilityReport;
  batchPlan: BatchPlanItem[];
  activePlanItem: BatchPlanItem | null;
  sourceVideoAssets: MediaAsset[];
  audioAssets: MediaAsset[];
  brandAssets: BrandAssetItem[];
  rhythmProfiles: RhythmProfileItem[];
  mergedRhythmProfiles: RhythmProfileItem[];
  candidateProfiles: ParsedBatchProfile[];
  customOverrideIdSet: Set<string>;
  standardProfileCount: number;
  titleTemplates: TitleDesignTemplate[];
  activeTitleTemplate: TitleDesignTemplate | null;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  selectedOverlayOption: BatchOverlayOption | null;
  selectedLutOption: BatchLutOption | null;
  activeLutBeforeUrl: string;
  activeLutAfterUrl: string;
  sampleThumbImg: HTMLImageElement | null;
  primarySampleVideo: MediaAsset | null;
  assetTab: BatchPackagingTabKey;
  setAssetTab: (tab: BatchPackagingTabKey) => void;
  uploadingSlotKind: 'intro' | 'outro' | 'overlay' | 'lut' | null;
  driveSlotLoading: { slot: BatchDriveSlotKey; label: string } | null;
  driveFolderAssets: {
    intro: MediaAsset[];
    outro: MediaAsset[];
    music: MediaAsset[];
    overlay: MediaAsset[];
  };
  driveFolderLuts: CubeLutAsset[];
  onOpenDriveFolderPicker: (slot: BatchDriveSlotKey) => void;
  onReloadDriveFolder: (slot: BatchDriveSlotKey, folderId: string, folderName: string) => void;
  onTriggerUploadVideo: () => void;
  onTriggerUploadMusic: () => void;
  onTriggerUploadIntro: () => void;
  onTriggerUploadOutro: () => void;
  onTriggerUploadOverlay: () => void;
  onTriggerUploadLut: () => void;
  onOpenManageRhythmProfiles?: () => void;
  onPreviewDemoItem: (
    item: BatchPlanItem,
    opts?: { seekToTime?: number; autoPlay?: boolean; selectClipType?: 'overlay' | 'text' }
  ) => void;
  // Inline Rhythm Editor state & handlers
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
  handleRhythmSceneValueChange: (idx: number, val: number) => void;
  handleAddRhythmScene: () => void;
  handleRemoveRhythmScene: (idx: number) => void;
  handleApplyInlineRhythm: (saveAdmin: boolean) => void;
  handleResetCustomRhythmProfile: (profileId: string) => void;
  toggleManualProfile: (profileId: string) => void;
  planSeed: number;
  // Bulk Title Import
  showBulkTitleImport: boolean;
  setShowBulkTitleImport: React.Dispatch<React.SetStateAction<boolean>>;
  bulkTitleDraft: string;
  setBulkTitleDraft: React.Dispatch<React.SetStateAction<string>>;
  // Presets
  savedPresets: BatchPresetTemplate[];
  activePresetId: string | null;
  activePresetName: string | null;
  showSavePresetForm: boolean;
  setShowSavePresetForm: React.Dispatch<React.SetStateAction<boolean>>;
  presetNameDraft: string;
  setPresetNameDraft: React.Dispatch<React.SetStateAction<string>>;
  presetDescDraft: string;
  setPresetDescDraft: React.Dispatch<React.SetStateAction<string>>;
  presetFeedback: { kind: 'ok' | 'warn' | 'err'; title: string; details: string[] } | null;
  setPresetFeedback: React.Dispatch<
    React.SetStateAction<{ kind: 'ok' | 'warn' | 'err'; title: string; details: string[] } | null>
  >;
  onSavePresetToLibrary: (andDownloadJson: boolean) => void;
  onQuickDownloadPreset: () => void;
  onTriggerImportPresetJson: () => void;
  onApplySavedPreset: (preset: BatchPresetTemplate) => void;
  onDownloadPresetJson: (preset: BatchPresetTemplate) => void;
  onDeleteSavedPreset: (preset: BatchPresetTemplate) => void;
  onNotify?: (msg: string) => void;
}

const BatchRhythmConfigPanelInner: React.FC<BatchRhythmConfigPanelProps> = ({
  config,
  setConfig,
  isRunningBatch,
  isAdminLoggedIn,
  feasibility,
  batchPlan,
  activePlanItem,
  sourceVideoAssets,
  audioAssets,
  brandAssets,
  rhythmProfiles,
  mergedRhythmProfiles,
  candidateProfiles,
  customOverrideIdSet,
  standardProfileCount,
  titleTemplates,
  activeTitleTemplate,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  selectedOverlayOption,
  selectedLutOption,
  activeLutBeforeUrl,
  activeLutAfterUrl,
  sampleThumbImg,
  primarySampleVideo,
  assetTab,
  setAssetTab,
  uploadingSlotKind,
  driveSlotLoading,
  driveFolderAssets,
  driveFolderLuts,
  onOpenDriveFolderPicker,
  onReloadDriveFolder,
  onTriggerUploadVideo,
  onTriggerUploadMusic,
  onTriggerUploadIntro,
  onTriggerUploadOutro,
  onTriggerUploadOverlay,
  onTriggerUploadLut,
  onOpenManageRhythmProfiles,
  onPreviewDemoItem,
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
  planSeed,
  showBulkTitleImport,
  setShowBulkTitleImport,
  bulkTitleDraft,
  setBulkTitleDraft,
  savedPresets,
  activePresetId,
  activePresetName,
  showSavePresetForm,
  setShowSavePresetForm,
  presetNameDraft,
  setPresetNameDraft,
  presetDescDraft,
  setPresetDescDraft,
  presetFeedback,
  setPresetFeedback,
  onSavePresetToLibrary,
  onQuickDownloadPreset,
  onTriggerImportPresetJson,
  onApplySavedPreset,
  onDownloadPresetJson,
  onDeleteSavedPreset,
  onNotify,
}) => {
  const totalTargetVideos = config.videoCount;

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

  return (
    <div className="divide-y divide-white/[0.06] text-xs">
      {/* Compact Feasibility + Clear Goal Summary Strip */}
      <div
        className={`px-3 py-2.5 border-b border-white/[0.07] space-y-2 ${
          feasibility.feasible
            ? 'bg-emerald-950/15 text-emerald-100'
            : 'bg-amber-950/25 text-amber-100'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[11px]">
            {feasibility.feasible ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Sẵn sàng xuất {totalTargetVideos} video</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Chưa đủ nguồn video</span>
              </>
            )}
          </span>
          <span className="font-mono-tabular text-[10.5px] text-zinc-300 shrink-0">
            Nguồn sạch: {feasibility.totalPoolDuration.toFixed(1)}s
          </span>
        </div>

        {/* Live Goal & Profile Summary Card */}
        <div className="p-2 rounded-lg bg-[#0B0C0E]/85 border border-white/[0.08] space-y-1 text-[10.5px] text-zinc-300">
          <div className="flex items-start justify-between gap-2">
            <span className="text-zinc-400 shrink-0">Mục tiêu lô:</span>
            <span className="text-right font-medium text-white">
              {totalTargetVideos} video ·{' '}
              {`${config.aspectRatio} (${config.exportResolution === '4k' ? '4K' : config.exportResolution})`}
            </span>
          </div>
          <div className="flex items-start justify-between gap-2">
            <span className="text-zinc-400 shrink-0">Nhịp Profile:</span>
            <span className="text-right text-[#E4B872] font-medium">
              {config.profileMode === 'auto'
                ? `Ngẫu nhiên xoay vòng (${candidateProfiles.length} mẫu)`
                : `Tự chọn ${candidateProfiles.length} mẫu (${
                    candidateProfiles
                      .slice(0, 2)
                      .map((p) => p.profile.name)
                      .join(', ') || 'Chưa chọn'
                  }${candidateProfiles.length > 2 ? ` +${candidateProfiles.length - 2}` : ''})`}
            </span>
          </div>
          <div className="text-[10px] text-zinc-400 pt-0.5 border-t border-white/[0.06]">
            Sửa từng Profile ở mục <strong className="text-zinc-200">2</strong> bên dưới, hoặc{' '}
            <strong className="text-zinc-200">nháy đúp vào từng dòng</strong> trong bảng Batch để sửa riêng 1 video.
          </div>
        </div>

        {!feasibility.feasible && (
          <div className="flex flex-wrap items-center gap-1.5">
            {feasibility.maxCreatableVideos >= 1 &&
              feasibility.maxCreatableVideos < config.videoCount && (
                <button
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() =>
                    setConfig((p) => ({
                      ...p,
                      videoCount: feasibility.maxCreatableVideos,
                    }))
                  }
                  className="h-6 px-2 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-100 text-[10.5px] font-semibold cursor-pointer"
                >
                  Giảm còn {feasibility.maxCreatableVideos} video
                </button>
              )}
            <button
              type="button"
              disabled={isRunningBatch}
              onClick={onTriggerUploadVideo}
              className="h-6 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] text-white text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Upload className="w-3 h-3 text-[#E4B872]" />
              <span>Thêm video</span>
            </button>
          </div>
        )}
      </div>

      {/* 1. Output Count, Aspect Ratio & Export Options */}
      <CollapsibleBlock
        title="1. Mục tiêu Số lượng & Tỷ lệ"
        badge={`${totalTargetVideos}v · ${config.aspectRatio}`}
        defaultOpen={true}
      >
        <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-300">Số video muốn tạo (1–30)</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isRunningBatch || config.videoCount <= 1}
                  onClick={() =>
                    setConfig((p) => ({ ...p, videoCount: Math.max(1, p.videoCount - 1) }))
                  }
                  className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] disabled:opacity-35 font-semibold cursor-pointer"
                >
                  -
                </button>
                <input
                  type="number"
                  min={1}
                  max={30}
                  disabled={isRunningBatch}
                  value={config.videoCount}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(30, Math.round(Number(e.target.value) || 1)));
                    setConfig((p) => ({ ...p, videoCount: val }));
                  }}
                  className="w-11 h-7 text-center rounded bg-[#0B0C0E] border border-white/[0.12] font-mono-tabular text-xs font-semibold text-white"
                />
                <button
                  type="button"
                  disabled={isRunningBatch || config.videoCount >= 30}
                  onClick={() =>
                    setConfig((p) => ({ ...p, videoCount: Math.min(30, p.videoCount + 1) }))
                  }
                  className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] disabled:opacity-35 font-semibold cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {[1, 5, 10, 20, 30].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => setConfig((p) => ({ ...p, videoCount: num }))}
                  className={`h-6 rounded text-[10.5px] font-mono-tabular cursor-pointer ${
                    config.videoCount === num
                      ? 'bg-[#232732] text-[#E4B872] font-semibold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {num}v
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-[10px] text-zinc-400 mb-1">Tỷ lệ khung hình đầu ra</div>
                <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(['16:9', '9:16', '4:5', '1:1'] as AspectRatio[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => setConfig((p) => ({ ...p, aspectRatio: r }))}
                      className={`h-6 rounded text-[10px] font-mono-tabular cursor-pointer ${
                        config.aspectRatio === r
                          ? 'bg-[#232732] text-[#E4B872] font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-zinc-400 mb-1">Độ phân giải</div>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(['720p', '1080p', '4k'] as ExportResolutionPreset[]).map((res) => (
                    <button
                      key={res}
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => setConfig((p) => ({ ...p, exportResolution: res }))}
                      className={`h-6 rounded text-[10px] font-mono-tabular cursor-pointer ${
                        config.exportResolution === res
                          ? 'bg-[#232732] text-[#E4B872] font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {res === '4k' ? '4K' : res}
                    </button>
                  ))}
                </div>
              </div>
            </div>
        </>

        <div className="grid grid-cols-2 gap-1.5 text-[10.5px] text-zinc-300">
          <label
            title="Tự tải từng file MP4 sau khi render xong (vẫn đóng gói ZIP ở cuối)"
            className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-[#0B0C0E]/70 border border-white/[0.07] cursor-pointer"
          >
            <input
              type="checkbox"
              disabled={isRunningBatch}
              checked={config.autoDownloadEach}
              onChange={(e) =>
                setConfig((p) => ({ ...p, autoDownloadEach: e.target.checked }))
              }
              className="accent-[#D4A359] w-3.5 h-3.5 shrink-0"
            />
            <span className="truncate">Tự tải từng file</span>
          </label>
          <label
            title="Tắt âm thanh gốc của các video footage nguồn"
            className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-[#0B0C0E]/70 border border-white/[0.07] cursor-pointer"
          >
            <input
              type="checkbox"
              disabled={isRunningBatch}
              checked={config.muteOriginalAudio}
              onChange={(e) =>
                setConfig((p) => ({ ...p, muteOriginalAudio: e.target.checked }))
              }
              className="accent-[#D4A359] w-3.5 h-3.5 shrink-0"
            />
            <span className="truncate">Tắt âm nguồn</span>
          </label>
        </div>
      </CollapsibleBlock>

      {/* 2. Profile Application Mode & Inline Rhythm Editor */}
      <CollapsibleBlock
        title="2. Nhịp cắt Profile & Sửa nhịp"
        badge={
          config.profileMode === 'auto'
            ? `Ngẫu nhiên · ${candidateProfiles.length}`
            : `Tự chọn · ${config.selectedProfileIds.length}`
        }
        defaultOpen={true}
      >
        <div className="text-[10.5px] text-zinc-400 leading-relaxed">
          Chọn cách gán nhịp cắt cảnh cho {totalTargetVideos} video đầu ra và nơi chỉnh sửa trực tiếp từng Profile:
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1">
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={() => handleOpenRhythmEditor(candidateProfiles[0]?.profile, false)}
            className="h-6 px-2 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/35 text-[10.5px] text-[#E4B872] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Edit3 className="w-3 h-3" />
            <span>Sửa Profile đang dùng</span>
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isRunningBatch}
              onClick={() => handleOpenRhythmEditor(undefined, true)}
              className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-[#E4B872]" />
              <span>Tạo Profile mới</span>
            </button>
            {onOpenManageRhythmProfiles && (
              <button
                type="button"
                onClick={onOpenManageRhythmProfiles}
                title="Mở Kho Profile nhịp Admin"
                className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <Settings className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {rhythmEditorOpen && (
          <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-[#D4A359]/50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#E4B872] text-[11px]">
                {rhythmEditTargetId ? 'Chỉnh sửa nhịp Profile' : 'Tạo Profile nhịp mới'}
              </span>
              <button
                type="button"
                onClick={() => setRhythmEditorOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <div className="col-span-2">
                <div className="text-[9.5px] text-zinc-400 mb-0.5">Tên Profile</div>
                <input
                  type="text"
                  value={rhythmDraftName}
                  onChange={(e) => setRhythmDraftName(e.target.value)}
                  placeholder="Tên Profile..."
                  className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.12] text-[11px] text-white"
                />
              </div>
              <div>
                <div className="text-[9.5px] text-zinc-400 mb-0.5">Tổng (giây)</div>
                <input
                  type="number"
                  min={1}
                  max={180}
                  step={0.5}
                  value={rhythmDraftTotalDuration}
                  onChange={(e) => setRhythmDraftTotalDuration(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full h-7 px-1.5 rounded bg-[#14171F] border border-white/[0.12] font-mono-tabular text-[11px] text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] text-zinc-400">
              <span>Nhịp từng cảnh (giây, cách dấu -)</span>
              <button
                type="button"
                onClick={() => {
                  if (parsedRhythmDraft.rawSum > 0) setRhythmDraftTotalDuration(parsedRhythmDraft.rawSum);
                }}
                className="text-[#E4B872] hover:underline cursor-pointer"
              >
                Khớp tổng ({parsedRhythmDraft.rawSum}s)
              </button>
            </div>
            <input
              type="text"
              value={rhythmDraftPattern}
              onChange={(e) => setRhythmDraftPattern(e.target.value)}
              className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.12] font-mono-tabular text-[11px] text-white"
            />
            {parsedRhythmDraft.rawDurations.length > 0 && (
              <div className="max-h-20 overflow-y-auto flex flex-wrap gap-1 p-1 rounded bg-[#14171F]">
                {parsedRhythmDraft.rawDurations.map((sec, idx) => (
                  <div
                    key={idx}
                    className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-[10px]"
                  >
                    <input
                      type="number"
                      min={0.2}
                      max={15}
                      step={0.1}
                      value={sec}
                      onChange={(e) => handleRhythmSceneValueChange(idx, Number(e.target.value) || 0.2)}
                      className="w-9 bg-transparent font-mono-tabular text-zinc-100 text-center focus:outline-none"
                    />
                    {parsedRhythmDraft.rawDurations.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRhythmScene(idx)}
                        className="text-zinc-500 hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={handleAddRhythmScene}
                  className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] text-[#E4B872] cursor-pointer"
                >
                  + Cảnh
                </button>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!parsedRhythmDraft.valid || rhythmSavingAdmin}
                onClick={() => handleApplyInlineRhythm(false)}
                className="flex-1 h-7 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[11px] font-semibold text-black cursor-pointer"
              >
                Áp dụng chỉnh sửa
              </button>
              {isAdminLoggedIn && (
                <button
                  type="button"
                  disabled={!parsedRhythmDraft.valid || rhythmSavingAdmin}
                  onClick={() => handleApplyInlineRhythm(true)}
                  className="h-7 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[11px] text-white cursor-pointer"
                >
                  Lưu Admin
                </button>
              )}
            </div>
          </div>
        )}

        <>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              <button
                type="button"
                disabled={isRunningBatch}
                onClick={() => setConfig((p) => ({ ...p, profileMode: 'auto' }))}
                className={`h-7 rounded text-[11px] cursor-pointer ${
                  config.profileMode === 'auto'
                    ? 'bg-[#232732] text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Ngẫu nhiên ({candidateProfiles.length})
              </button>
              <button
                type="button"
                disabled={isRunningBatch}
                onClick={() => setConfig((p) => ({ ...p, profileMode: 'manual' }))}
                className={`h-7 rounded text-[11px] cursor-pointer ${
                  config.profileMode === 'manual'
                    ? 'bg-[#232732] text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Tự chọn ({config.selectedProfileIds.length})
              </button>
            </div>

            {config.profileMode === 'auto' ? (
              <div className="space-y-1.5">
                <label className="flex items-center justify-between gap-2 p-2 rounded bg-[#0B0C0E]/70 border border-white/[0.07] text-[10.5px] text-zinc-300 cursor-pointer">
                  <span>Chỉ xoay vòng Profile chuẩn 25–45s ({standardProfileCount})</span>
                  <input
                    type="checkbox"
                    disabled={isRunningBatch}
                    checked={config.prefer25to45Profiles}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, prefer25to45Profiles: e.target.checked }))
                    }
                    className="accent-[#D4A359] w-3.5 h-3.5 shrink-0"
                  />
                </label>
                <div className="text-[10px] text-zinc-400">
                  Các Profile đang được xoay vòng ngẫu nhiên (bấm <strong className="text-zinc-200">Bút chì</strong> để sửa trực tiếp):
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                  {candidateProfiles.map((cp) => {
                    const prof = cp.profile;
                    const isCustomEdited = customOverrideIdSet.has(prof.id);
                    return (
                      <div
                        key={prof.id}
                        className="p-1.5 rounded border bg-[#0B0C0E]/70 border-white/[0.08] text-zinc-200"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-medium truncate">{prof.name}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="font-mono-tabular text-[10px] text-[#E4B872]">
                              {cp.sceneCount}c · {cp.totalDuration}s
                            </span>
                            <button
                              type="button"
                              disabled={isRunningBatch}
                              title={`Sửa Profile "${prof.name}"`}
                              onClick={() => handleOpenRhythmEditor(prof, false)}
                              className="p-1 rounded bg-white/[0.06] hover:bg-white/[0.15] text-zinc-300 hover:text-white cursor-pointer"
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                            </button>
                            {isCustomEdited && (
                              <button
                                type="button"
                                disabled={isRunningBatch}
                                title="Khôi phục Profile gốc"
                                onClick={() => handleResetCustomRhythmProfile(prof.id)}
                                className="p-1 rounded bg-white/[0.06] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 cursor-pointer"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[9.5px] font-mono-tabular text-zinc-500 truncate mt-0.5">
                          {prof.pattern}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="text-[10px] text-zinc-400">
                  Bấm để tích chọn Profile muốn dùng (có thể chọn nhiều để xoay vòng):
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                  {mergedRhythmProfiles.map((prof) => {
                    const selected = config.selectedProfileIds.includes(prof.id);
                    const std = isBatchStandardProfile(prof);
                    const isCustomEdited = customOverrideIdSet.has(prof.id);
                    return (
                      <div
                        key={prof.id}
                        onClick={() => {
                          if (!isRunningBatch) toggleManualProfile(prof.id);
                        }}
                        className={`p-1.5 rounded border text-left cursor-pointer ${
                          selected
                            ? 'bg-[#181C26] border-[#D4A359]/55 text-white'
                            : 'bg-[#0B0C0E]/60 border-white/[0.07] text-zinc-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border ${
                                selected
                                  ? 'bg-[#D4A359] border-[#D4A359] text-black'
                                  : 'border-white/25 bg-transparent'
                              }`}
                            >
                              {selected && <Check className="w-2.5 h-2.5" />}
                            </span>
                            <span className="text-[11px] font-medium truncate">{prof.name}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="font-mono-tabular text-[10px] text-[#E4B872]">
                              {prof.totalDuration}s{std ? ' · Chuẩn' : ''}
                            </span>
                            <button
                              type="button"
                              disabled={isRunningBatch}
                              title={`Sửa Profile "${prof.name}"`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenRhythmEditor(prof, false);
                              }}
                              className="p-0.5 rounded bg-white/[0.06] hover:bg-white/[0.15] text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <Edit3 className="w-2.5 h-2.5" />
                            </button>
                            {isCustomEdited && (
                              <button
                                type="button"
                                disabled={isRunningBatch}
                                title="Khôi phục Profile gốc"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleResetCustomRhythmProfile(prof.id);
                                }}
                                className="p-0.5 rounded bg-white/[0.06] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 cursor-pointer"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[9.5px] font-mono-tabular text-zinc-500 truncate mt-0.5 pl-5">
                          {prof.pattern}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
      </CollapsibleBlock>

      {/* 3. Đóng gói (Intro, Outro, Nhạc, Title, Overlay, LUT, Chuyển cảnh) */}
      <CollapsibleBlock
        title="3. Đóng gói (Intro / Nhạc / Title / MOV / LUT)"
        defaultOpen={true}
      >
        <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
          {(
            [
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
                  (config.transitionSettings?.mode ?? 'none') !== 'none' ||
                  (config.transitionSettings?.endingTransition ?? 'none') !== 'none',
              },
            ] as Array<{ id: BatchPackagingTabKey; label: string; active: boolean }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setAssetTab(t.id)}
              className={`h-7 px-1 rounded text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                assetTab === t.id
                  ? 'bg-[#232732] text-white font-semibold border border-white/[0.12]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  t.active ? 'bg-emerald-400' : 'bg-zinc-700'
                }`}
              />
              <span className="truncate">{t.label}</span>
            </button>
          ))}
        </div>

        {/* INTRO */}
        {assetTab === 'intro' && (
          <div className="p-2 rounded bg-[#14171F] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-zinc-200 text-[11px]">
                Intro ({introPool.length})
              </span>
              <button
                type="button"
                disabled={isRunningBatch || uploadingSlotKind === 'intro'}
                onClick={onTriggerUploadIntro}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3 text-[#E4B872]" />
                <span>Tải lên</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'library', label: 'Kho Studio' },
                  { id: 'drive_folder', label: 'Drive' },
                ] as Array<{ id: BatchSlotSourceScope; label: string }>
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => {
                    setConfig((p) => ({ ...p, introSourceScope: sc.id }));
                    if (sc.id === 'drive_folder' && !config.introDriveFolderId) {
                      onOpenDriveFolderPicker('intro');
                    }
                  }}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.introSourceScope === sc.id
                      ? 'bg-[#232732] text-white font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            {config.introSourceScope === 'drive_folder' && (
              <div className="p-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="text-[10.5px] text-zinc-100 truncate">
                    {config.introDriveFolderName || 'Chưa chọn thư mục'}
                  </div>
                  <div className="text-[9.5px] text-zinc-400">
                    {driveFolderAssets.intro.length} tệp
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() => onOpenDriveFolderPicker('intro')}
                    className="h-6 px-2 rounded bg-[#D4A359] text-black font-semibold text-[10px] cursor-pointer"
                  >
                    {driveSlotLoading?.slot === 'intro' ? '...' : 'Chọn'}
                  </button>
                  {config.introDriveFolderId && (
                    <button
                      type="button"
                      onClick={() =>
                        onReloadDriveFolder('intro', config.introDriveFolderId!, config.introDriveFolderName || 'Drive')
                      }
                      className="h-6 px-1.5 rounded bg-white/[0.06] text-zinc-300 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'none', label: 'Không' },
                  { id: 'manual', label: '1 mẫu' },
                  { id: 'auto_no_repeat', label: 'Ngẫu nhiên' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => setConfig((p) => ({ ...p, introMode: m.id }))}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.introMode === m.id
                      ? 'bg-[#232732] text-[#E4B872] font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {config.introMode === 'manual' && (
              <div className="space-y-1">
                <select
                  disabled={isRunningBatch}
                  value={config.introChoiceId}
                  onChange={(e) => setConfig((p) => ({ ...p, introChoiceId: e.target.value }))}
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                >
                  {introPool.length > 0 && (
                    <optgroup label="Kho Media / Preset">
                      {introPool.map((opt) => (
                        <option key={opt.choiceId} value={opt.choiceId}>
                          {opt.label} ({opt.duration.toFixed(1)}s)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {titleTemplates.length > 0 && (
                    <optgroup label="Kho Title mẫu">
                      {titleTemplates.map((t) => (
                        <option key={`tpl_title:${t.id}`} value={`tpl_title:${t.id}`}>
                          {t.name} (Kho Title mẫu)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {motionTitleTemplates.length > 0 && (
                    <optgroup label="Motion Title">
                      {motionTitleTemplates.map((m) => (
                        <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                          {m.metadata.name} ({m.timing.totalDurationSec.toFixed(1)}s)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {motionStudioTemplates.length > 0 && (
                    <optgroup label="Motion Studio">
                      {motionStudioTemplates.map((m) => (
                        <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                          {m.metadata.name} ({m.timing.totalDurationSec.toFixed(1)}s)
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {(config.introChoiceId.startsWith('tpl_title:') ||
                  config.introChoiceId.startsWith('tpl_motion:')) && (
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() => {
                      setUniversalTemplates(listAllUniversalTemplates(true));
                      onNotify?.('Đã cập nhật dữ liệu Intro mới nhất từ kho.');
                    }}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Cập nhật từ kho</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* OUTRO */}
        {assetTab === 'outro' && (
          <div className="p-2 rounded bg-[#14171F] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-zinc-200 text-[11px]">
                Outro ({outroPool.length})
              </span>
              <button
                type="button"
                disabled={isRunningBatch || uploadingSlotKind === 'outro'}
                onClick={onTriggerUploadOutro}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3 text-[#E4B872]" />
                <span>Tải lên</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'library', label: 'Kho Studio' },
                  { id: 'drive_folder', label: 'Drive' },
                ] as Array<{ id: BatchSlotSourceScope; label: string }>
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => {
                    setConfig((p) => ({ ...p, outroSourceScope: sc.id }));
                    if (sc.id === 'drive_folder' && !config.outroDriveFolderId) {
                      onOpenDriveFolderPicker('outro');
                    }
                  }}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.outroSourceScope === sc.id
                      ? 'bg-[#232732] text-white font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            {config.outroSourceScope === 'drive_folder' && (
              <div className="p-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="text-[10.5px] text-zinc-100 truncate">
                    {config.outroDriveFolderName || 'Chưa chọn thư mục'}
                  </div>
                  <div className="text-[9.5px] text-zinc-400">
                    {driveFolderAssets.outro.length} tệp
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() => onOpenDriveFolderPicker('outro')}
                    className="h-6 px-2 rounded bg-[#D4A359] text-black font-semibold text-[10px] cursor-pointer"
                  >
                    {driveSlotLoading?.slot === 'outro' ? '...' : 'Chọn'}
                  </button>
                  {config.outroDriveFolderId && (
                    <button
                      type="button"
                      onClick={() =>
                        onReloadDriveFolder('outro', config.outroDriveFolderId!, config.outroDriveFolderName || 'Drive')
                      }
                      className="h-6 px-1.5 rounded bg-white/[0.06] text-zinc-300 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'none', label: 'Không' },
                  { id: 'manual', label: '1 mẫu' },
                  { id: 'auto_no_repeat', label: 'Ngẫu nhiên' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => setConfig((p) => ({ ...p, outroMode: m.id }))}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.outroMode === m.id
                      ? 'bg-[#232732] text-[#E4B872] font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {config.outroMode === 'manual' && outroPool.length > 0 && (
              <select
                disabled={isRunningBatch}
                value={config.outroChoiceId}
                onChange={(e) => setConfig((p) => ({ ...p, outroChoiceId: e.target.value }))}
                className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
              >
                {outroPool.map((opt) => (
                  <option key={opt.choiceId} value={opt.choiceId}>
                    {opt.label} ({opt.duration.toFixed(1)}s)
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* MUSIC */}
        {assetTab === 'music' && (
          <div className="p-2 rounded bg-[#14171F] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-zinc-200 text-[11px] inline-flex items-center gap-1">
                <Music className="w-3 h-3 text-[#E4B872]" /> Nhạc ({musicPool.length})
              </span>
              <button
                type="button"
                disabled={isRunningBatch}
                onClick={onTriggerUploadMusic}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3 text-[#E4B872]" />
                <span>Tải nhạc</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'library', label: 'Kho Studio' },
                  { id: 'drive_folder', label: 'Drive' },
                ] as Array<{ id: BatchSlotSourceScope; label: string }>
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => {
                    setConfig((p) => ({ ...p, musicSourceScope: sc.id }));
                    if (sc.id === 'drive_folder' && !config.musicDriveFolderId) {
                      onOpenDriveFolderPicker('music');
                    }
                  }}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.musicSourceScope === sc.id
                      ? 'bg-[#232732] text-white font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            {config.musicSourceScope === 'drive_folder' && (
              <div className="p-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-1.5">
                <span className="text-[10.5px] text-zinc-200 truncate">
                  {config.musicDriveFolderName || 'Chưa chọn thư mục'} ({driveFolderAssets.music.length})
                </span>
                <button
                  type="button"
                  onClick={() => onOpenDriveFolderPicker('music')}
                  className="h-6 px-2 rounded bg-[#D4A359] text-black font-semibold text-[10px] cursor-pointer shrink-0"
                >
                  Chọn
                </button>
              </div>
            )}
            <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'none', label: 'Không' },
                  { id: 'manual', label: '1 bài' },
                  { id: 'auto_no_repeat', label: 'Ngẫu nhiên' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => setConfig((p) => ({ ...p, musicMode: m.id }))}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.musicMode === m.id
                      ? 'bg-[#232732] text-[#E4B872] font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {config.musicMode !== 'none' && (
              <>
                {config.musicMode === 'manual' && musicPool.length > 0 && (
                  <select
                    disabled={isRunningBatch}
                    value={config.musicChoiceId}
                    onChange={(e) => setConfig((p) => ({ ...p, musicChoiceId: e.target.value }))}
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                  >
                    {musicPool.map((m) => (
                      <option key={m.choiceId} value={m.choiceId}>
                        {m.label} ({formatDurationMMSS(m.mediaAsset.duration)})
                      </option>
                    ))}
                  </select>
                )}
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'full_video', label: 'Toàn bài' },
                      { id: 'body_only', label: 'Chỉ thân' },
                      { id: 'custom', label: 'Mốc (s)' },
                    ] as const
                  ).map((tm) => (
                    <button
                      key={tm.id}
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => setConfig((p) => ({ ...p, musicTimelineMode: tm.id }))}
                      className={`h-6 rounded text-[10px] cursor-pointer ${
                        config.musicTimelineMode === tm.id
                          ? 'bg-white/20 text-white font-semibold'
                          : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>
                {config.musicTimelineMode === 'custom' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={config.musicCustomStartAnchor}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          musicCustomStartAnchor: e.target.value as BatchMusicStartAnchor,
                        }))
                      }
                      className="h-7 px-1 rounded bg-[#0B0C0E] border border-white/[0.1] text-[10.5px] text-white"
                    >
                      <option value="from_0">Từ 0s +</option>
                      <option value="after_intro">Sau Intro +</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={config.musicStartSec}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, musicStartSec: Math.max(0, Number(e.target.value) || 0) }))
                      }
                      className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                    />
                    <select
                      value={config.musicEndMode}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, musicEndMode: e.target.value as BatchMusicEndMode }))
                      }
                      className="h-7 px-1 rounded bg-[#0B0C0E] border border-white/[0.1] text-[10.5px] text-white"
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
                          setConfig((p) => ({ ...p, musicEndSec: Math.max(1, Number(e.target.value) || 10) }))
                        }
                        className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    )}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] text-zinc-400">Vol</span>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={config.musicVolume}
                    onChange={(e) => setConfig((p) => ({ ...p, musicVolume: Number(e.target.value) }))}
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="font-mono-tabular text-[10.5px] text-[#E4B872]">
                    {Math.round(config.musicVolume * 100)}%
                  </span>
                </div>
                <label className="flex items-center justify-between gap-2 text-[10.5px] text-zinc-300 cursor-pointer">
                  <span>Smart Music Trim</span>
                  <input
                    type="checkbox"
                    checked={config.autoSmartTrimMusic}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, autoSmartTrimMusic: e.target.checked }))
                    }
                    className="accent-[#D4A359] w-3.5 h-3.5"
                  />
                </label>
              </>
            )}
          </div>
        )}

        {/* TITLE */}
        {assetTab === 'title' && (
          <div className="p-2 rounded bg-[#14171F] border border-white/[0.07] space-y-2">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="font-medium text-zinc-100 text-[11px] inline-flex items-center gap-1">
                <Type className="w-3 h-3 text-[#E4B872]" /> Chèn Title lên Batch
              </span>
              <input
                type="checkbox"
                disabled={isRunningBatch}
                checked={config.titleEnabled}
                onChange={(e) => setConfig((p) => ({ ...p, titleEnabled: e.target.checked }))}
                className="accent-[#D4A359] w-3.5 h-3.5"
              />
            </label>
            {config.titleEnabled && (
              <>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(
                    [
                      { id: 'single', label: '1 mẫu' },
                      { id: 'random_cycle', label: 'Xoay vòng' },
                      { id: 'per_video', label: 'Từng vid' },
                    ] as Array<{ id: BatchTitleMode; label: string }>
                  ).map((tm) => (
                    <button
                      key={tm.id}
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => setConfig((p) => ({ ...p, titleMode: tm.id }))}
                      className={`h-6 rounded text-[10.5px] cursor-pointer ${
                        config.titleMode === tm.id
                          ? 'bg-[#232732] text-[#E4B872] font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>

                {config.titleMode === 'single' && (
                  <>
                    <div className="flex items-center gap-1">
                      <select
                        disabled={isRunningBatch}
                        value={config.titleTemplateId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const isMotion = nextId.startsWith('tpl_motion:');
                          const found = isMotion
                            ? undefined
                            : titleTemplates.find((t) => t.id === nextId);
                          setConfig((p) => ({
                            ...p,
                            titleTemplateId: nextId,
                            titleX: isMotion ? 50 : (found?.textConfig.x ?? p.titleX),
                            titleY: isMotion ? 50 : (found?.textConfig.y ?? p.titleY),
                            titleMaxWidthPercent:
                              found?.textConfig.maxWidthPercent ?? p.titleMaxWidthPercent,
                          }));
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
                        disabled={isRunningBatch}
                        title="Cập nhật mẫu Title / Motion mới nhất từ kho"
                        onClick={() => {
                          setUniversalTemplates(listAllUniversalTemplates(true));
                          onNotify?.('Đã đồng bộ mẫu Title / Motion mới nhất.');
                        }}
                        className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer shrink-0"
                      >
                        <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                      </button>
                    </div>
                    {config.titleTemplateId.startsWith('tpl_motion:') ? (
                      <div className="px-2 py-1.5 rounded bg-[#0B0C0E] border border-[#D4A359]/30 text-[10.5px] text-[#E4B872]">
                        Đang dùng mẫu Motion nền trong suốt:{' '}
                        <span className="font-semibold text-white">
                          {universalTemplates.find(
                            (u) => `tpl_motion:${u.metadata.id}` === config.titleTemplateId
                          )?.metadata.name || 'Motion Template'}
                        </span>
                      </div>
                    ) : activeTitleTemplate ? (
                      <div className="rounded overflow-hidden border border-white/10">
                        <MiniTitleTemplateCanvas
                          tpl={activeTitleTemplate}
                          lineTextsOverride={[config.titleLine1, config.titleLine2]}
                          customTextOverride={[config.titleLine1, config.titleLine2].filter(Boolean).join('\n')}
                          heightClass="h-[60px]"
                        />
                      </div>
                    ) : null}
                    <input
                      type="text"
                      value={config.titleLine1}
                      onChange={(e) => setConfig((p) => ({ ...p, titleLine1: e.target.value }))}
                      placeholder="Dòng tiêu đề chính..."
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    />
                    <input
                      type="text"
                      value={config.titleLine2}
                      onChange={(e) => setConfig((p) => ({ ...p, titleLine2: e.target.value }))}
                      placeholder="Dòng mô tả phụ..."
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    />
                  </>
                )}

                {config.titleMode === 'random_cycle' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="text-zinc-300">Nội dung ({config.titleContentBank.length})</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setShowBulkTitleImport((v) => !v)}
                          className="px-1.5 py-0.5 rounded bg-white/8 text-[10px] text-zinc-200 cursor-pointer"
                        >
                          {showBulkTitleImport ? 'Đóng' : 'Nhập nhanh'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              titleContentBank: [
                                ...p.titleContentBank,
                                { id: generateId('tc'), line1: '', line2: '' },
                              ],
                            }))
                          }
                          className="px-1.5 py-0.5 rounded bg-[#D4A359] text-black font-semibold text-[10px] cursor-pointer"
                        >
                          + Thêm
                        </button>
                      </div>
                    </div>
                    {showBulkTitleImport && (
                      <div className="p-1.5 rounded bg-[#0B0C0E] border border-[#D4A359]/35 space-y-1">
                        <textarea
                          rows={3}
                          value={bulkTitleDraft}
                          onChange={(e) => setBulkTitleDraft(e.target.value)}
                          placeholder="Dòng 1 | Dòng 2"
                          className="w-full p-1.5 rounded bg-[#14171F] border border-white/10 text-[10.5px] text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const lines = bulkTitleDraft.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                            if (lines.length === 0) return;
                            const parsed = lines.map((line) => {
                              const parts = line.split('|');
                              return {
                                id: generateId('tc'),
                                line1: (parts[0] || '').trim(),
                                line2: (parts.slice(1).join('|') || '').trim(),
                              };
                            });
                            setConfig((p) => ({ ...p, titleContentBank: parsed }));
                            setBulkTitleDraft('');
                            setShowBulkTitleImport(false);
                            onNotify?.(`Đã nạp ${parsed.length} bộ tiêu đề xoay vòng.`);
                          }}
                          className="w-full h-6 rounded bg-[#D4A359] text-black font-semibold text-[10.5px] cursor-pointer"
                        >
                          Áp dụng
                        </button>
                      </div>
                    )}
                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {config.titleContentBank.map((item, idx) => (
                        <div key={item.id} className="p-1.5 rounded bg-[#0B0C0E] border border-white/8 space-y-1">
                          <div className="flex items-center justify-between text-[9.5px] text-[#E4B872]">
                            <span>#{idx + 1}</span>
                            {config.titleContentBank.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfig((p) => ({
                                    ...p,
                                    titleContentBank: p.titleContentBank.filter((x) => x.id !== item.id),
                                  }))
                                }
                                className="text-zinc-500 hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={item.line1}
                            onChange={(e) => {
                              const val = e.target.value;
                              setConfig((p) => ({
                                ...p,
                                titleContentBank: p.titleContentBank.map((x) =>
                                  x.id === item.id ? { ...x, line1: val } : x
                                ),
                              }));
                            }}
                            placeholder="Dòng 1..."
                            className="w-full h-6 px-1.5 rounded bg-[#14171F] border border-white/10 text-[10.5px] text-white"
                          />
                          <input
                            type="text"
                            value={item.line2}
                            onChange={(e) => {
                              const val = e.target.value;
                              setConfig((p) => ({
                                ...p,
                                titleContentBank: p.titleContentBank.map((x) =>
                                  x.id === item.id ? { ...x, line2: val } : x
                                ),
                              }));
                            }}
                            placeholder="Dòng 2..."
                            className="w-full h-6 px-1.5 rounded bg-[#14171F] border border-white/10 text-[10.5px] text-zinc-200"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {config.titleMode === 'per_video' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const nextMap: Record<number, BatchPerVideoTitleOverride> = {};
                        for (const rowItem of batchPlan) {
                          nextMap[rowItem.index] = {
                            enabled: rowItem.titleEnabledResolved,
                            templateId: rowItem.titleTemplateId,
                            line1: rowItem.titleLine1,
                            line2: rowItem.titleLine2,
                            startMode: rowItem.titleStartMode,
                            offsetSec: rowItem.titleOffsetSec,
                            durationSec: rowItem.titleDuration,
                          };
                        }
                        setConfig((p) => ({ ...p, titleOverridesByIndex: nextMap }));
                        onNotify?.('Đã khóa cấu hình từng dòng.');
                      }}
                      className="flex-1 h-7 rounded bg-white/8 hover:bg-white/15 text-[10.5px] text-zinc-200 cursor-pointer"
                    >
                      Khóa từng dòng
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1">
                  <select
                    value={config.titleStartMode}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        titleStartMode: e.target.value as 'after_intro' | 'absolute',
                      }))
                    }
                    className="h-7 px-1 rounded bg-[#0B0C0E] border border-white/[0.1] text-[10px] text-white"
                  >
                    <option value="after_intro">Sau Intro+</option>
                    <option value="absolute">Từ 0s+</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={config.titleOffsetSec}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, titleOffsetSec: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    title="Xuất hiện (s)"
                    className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                  />
                  <input
                    type="number"
                    min={0.5}
                    max={25}
                    step={0.5}
                    value={config.titleDurationSec}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, titleDurationSec: Math.max(0.5, Number(e.target.value) || 3) }))
                    }
                    title="Thời lượng (s)"
                    className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400">Scale</span>
                  <input
                    type="range"
                    min={40}
                    max={180}
                    step={5}
                    value={config.titleScale ?? 100}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, titleScale: Number(e.target.value) || 100 }))
                    }
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="font-mono-tabular text-[10.5px] text-[#E4B872]">
                    {Math.round(config.titleScale ?? 100)}%
                  </span>
                </div>
                <select
                  value={config.titleAnimationPreset}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      titleAnimationPreset: e.target.value as TitleAnimationPresetId,
                    }))
                  }
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                >
                  <option value="none">Fade cơ bản</option>
                  {TITLE_ANIMATION_PRESETS.map((ap) => (
                    <option key={ap.id} value={ap.id}>{ap.label}</option>
                  ))}
                </select>
              </>
            )}
          </div>
        )}

        {/* OVERLAY */}
        {assetTab === 'overlay' && (
          <div className="p-2 rounded bg-[#14171F] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-zinc-100">
                <input
                  type="checkbox"
                  checked={config.overlayEnabled}
                  onChange={(e) => setConfig((p) => ({ ...p, overlayEnabled: e.target.checked }))}
                  className="accent-[#D4A359] w-3.5 h-3.5"
                />
                <Film className="w-3 h-3 text-[#E4B872]" />
                <span>Overlay (.MOV)</span>
              </label>
              <button
                type="button"
                disabled={isRunningBatch || uploadingSlotKind === 'overlay'}
                onClick={onTriggerUploadOverlay}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 cursor-pointer"
              >
                + .MOV
              </button>
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'library', label: `Kho (${overlayPool.length})` },
                  { id: 'drive_folder', label: 'Drive' },
                ] as Array<{ id: BatchSlotSourceScope; label: string }>
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setConfig((p) => ({ ...p, overlaySourceScope: sc.id }));
                    if (sc.id === 'drive_folder' && !config.overlayDriveFolderId) {
                      onOpenDriveFolderPicker('overlay');
                    }
                  }}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.overlaySourceScope === sc.id
                      ? 'bg-[#232732] text-white font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            {config.overlaySourceScope === 'drive_folder' && (
              <div className="p-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-1.5">
                <span className="text-[10.5px] text-zinc-200 truncate">
                  {config.overlayDriveFolderName || 'Chưa chọn thư mục'} ({driveFolderAssets.overlay.length})
                </span>
                <button
                  type="button"
                  onClick={() => onOpenDriveFolderPicker('overlay')}
                  className="h-6 px-2 rounded bg-[#D4A359] text-black font-semibold text-[10px] cursor-pointer shrink-0"
                >
                  Chọn
                </button>
              </div>
            )}
            {config.overlayEnabled && (
              <>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(
                    [
                      { id: 'single', label: '1 mẫu' },
                      { id: 'random_cycle', label: 'Ngẫu nhiên' },
                      { id: 'per_video', label: 'Từng vid' },
                    ] as Array<{ id: BatchOverlayMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, overlayMode: m.id }))}
                      className={`h-6 rounded text-[10.5px] cursor-pointer ${
                        config.overlayMode === m.id
                          ? 'bg-[#232732] text-[#E4B872] font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {config.overlayMode === 'single' && (
                  <div className="flex items-center gap-1">
                    <select
                      value={config.overlayChoiceId}
                      onChange={(e) => setConfig((p) => ({ ...p, overlayChoiceId: e.target.value }))}
                      className="flex-1 min-w-0 h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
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
                        onNotify?.('Đã đồng bộ dữ liệu Overlay từ kho.');
                      }}
                      className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: 'whole_video', label: 'Toàn video' },
                      { id: 'body_only', label: 'Chỉ thân' },
                      { id: 'after_intro', label: 'Sau Intro+' },
                      { id: 'absolute', label: 'Từ 0s+' },
                    ] as Array<{ id: BatchOverlayTimingMode; label: string }>
                  ).map((tm) => (
                    <button
                      key={tm.id}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, overlayTimingMode: tm.id }))}
                      className={`h-6 rounded text-[10px] cursor-pointer ${
                        config.overlayTimingMode === tm.id
                          ? 'bg-white/20 text-white font-semibold'
                          : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>
                {(config.overlayTimingMode === 'after_intro' || config.overlayTimingMode === 'absolute') && (
                  <div className="grid grid-cols-3 gap-1">
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={config.overlayOffsetSec}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, overlayOffsetSec: Math.max(0, Number(e.target.value) || 0) }))
                      }
                      className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                    />
                    <select
                      value={config.overlayEndMode}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, overlayEndMode: e.target.value as BatchOverlayEndMode }))
                      }
                      className="h-7 px-1 rounded bg-[#0B0C0E] border border-white/[0.1] text-[10px] text-white"
                    >
                      <option value="to_end">Hết vid</option>
                      <option value="before_outro">Trước Out</option>
                      <option value="duration">Dài (s)</option>
                    </select>
                    {config.overlayEndMode === 'duration' && (
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={config.overlayDurationSec}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            overlayDurationSec: Math.max(0.5, Number(e.target.value) || 5),
                          }))
                        }
                        className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-[11px] text-white"
                      />
                    )}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400">Độ mờ</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={config.overlayOpacity}
                    onChange={(e) => setConfig((p) => ({ ...p, overlayOpacity: Number(e.target.value) }))}
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="font-mono-tabular text-[10px] text-[#E4B872]">
                    {Math.round(config.overlayOpacity * 100)}%
                  </span>
                </div>
                <select
                  value={config.overlayBlendMode}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, overlayBlendMode: e.target.value as OverlayBlendMode }))
                  }
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[10.5px] text-white"
                >
                  {OVERLAY_BLEND_MODES.map((bm) => (
                    <option key={bm.value} value={bm.value}>{bm.label}</option>
                  ))}
                </select>
                {selectedOverlayOption && activePlanItem && (
                  <button
                    type="button"
                    disabled={isRunningBatch || !feasibility.usableVideoCount}
                    onClick={() =>
                      onPreviewDemoItem(activePlanItem, {
                        seekToTime: activePlanItem.overlayStartTime ?? activePlanItem.introDuration,
                        autoPlay: true,
                        selectClipType: 'overlay',
                      })
                    }
                    className="w-full h-7 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/30 text-[#E4B872] text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Nhảy tới Overlay trên Canvas</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* LUT */}
        {assetTab === 'lut' && (
          <div className="p-2 rounded bg-[#14171F] border border-white/[0.07] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-zinc-100">
                <input
                  type="checkbox"
                  checked={config.lutEnabled}
                  onChange={(e) => setConfig((p) => ({ ...p, lutEnabled: e.target.checked }))}
                  className="accent-[#D4A359] w-3.5 h-3.5"
                />
                <Palette className="w-3 h-3 text-[#E4B872]" />
                <span>LUT màu (.cube)</span>
              </label>
              <button
                type="button"
                disabled={isRunningBatch || uploadingSlotKind === 'lut'}
                onClick={onTriggerUploadLut}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 cursor-pointer"
              >
                + .cube
              </button>
            </div>
            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              {(
                [
                  { id: 'library', label: `Kho (${lutPool.length})` },
                  { id: 'drive_folder', label: 'Drive' },
                ] as Array<{ id: BatchSlotSourceScope; label: string }>
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setConfig((p) => ({ ...p, lutSourceScope: sc.id }));
                    if (sc.id === 'drive_folder' && !config.lutDriveFolderId) {
                      onOpenDriveFolderPicker('lut');
                    }
                  }}
                  className={`h-6 rounded text-[10.5px] cursor-pointer ${
                    config.lutSourceScope === sc.id
                      ? 'bg-[#232732] text-white font-semibold'
                      : 'text-zinc-400'
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>
            {config.lutSourceScope === 'drive_folder' && (
              <div className="p-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-1.5">
                <span className="text-[10.5px] text-zinc-200 truncate">
                  {config.lutDriveFolderName || 'Chưa chọn'} ({driveFolderLuts.length})
                </span>
                <button
                  type="button"
                  onClick={() => onOpenDriveFolderPicker('lut')}
                  className="h-6 px-2 rounded bg-[#D4A359] text-black font-semibold text-[10px] cursor-pointer"
                >
                  Chọn
                </button>
              </div>
            )}
            {config.lutEnabled && (
              <>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(
                    [
                      { id: 'single', label: '1 LUT' },
                      { id: 'random_cycle', label: 'Ngẫu nhiên' },
                      { id: 'per_video', label: 'Từng vid' },
                    ] as Array<{ id: BatchLutMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, lutMode: m.id }))}
                      className={`h-6 rounded text-[10.5px] cursor-pointer ${
                        config.lutMode === m.id
                          ? 'bg-[#232732] text-[#E4B872] font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {selectedLutOption && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="relative rounded overflow-hidden border border-white/10 aspect-[16/10] bg-black">
                      {activeLutBeforeUrl && (
                        <img src={activeLutBeforeUrl} alt="Gốc" className="w-full h-full object-cover" />
                      )}
                      <span className="absolute bottom-0.5 left-1 text-[9px] text-zinc-200 bg-black/65 px-1 rounded">
                        Gốc
                      </span>
                    </div>
                    <div className="relative rounded overflow-hidden border border-[#D4A359]/50 aspect-[16/10] bg-black">
                      {activeLutAfterUrl && (
                        <img src={activeLutAfterUrl} alt="LUT" className="w-full h-full object-cover" />
                      )}
                      <span className="absolute bottom-0.5 left-1 text-[9px] text-[#E4B872] bg-black/75 px-1 rounded">
                        {Math.round(config.lutIntensity * 100)}%
                      </span>
                    </div>
                  </div>
                )}
                {config.lutMode === 'single' && lutPool.length > 0 && (
                  <div className="max-h-32 overflow-y-auto grid grid-cols-2 gap-1">
                    {lutPool.map((opt) => {
                      const selected = opt.choiceId === config.lutChoiceId;
                      const thumbUrl = renderLutThumbnailDataUrl(
                        opt.lut,
                        sampleThumbImg?.src || primarySampleVideo?.thumbnailUrl,
                        sampleThumbImg,
                        0.85
                      );
                      return (
                        <button
                          key={opt.choiceId}
                          type="button"
                          onClick={() => setConfig((p) => ({ ...p, lutChoiceId: opt.choiceId }))}
                          className={`rounded overflow-hidden border text-left cursor-pointer ${
                            selected
                              ? 'border-[#D4A359] bg-[#D4A359]/12'
                              : 'border-white/10 bg-[#0B0C0E]'
                          }`}
                        >
                          <div className="aspect-[16/9] bg-black">
                            {thumbUrl && (
                              <img src={thumbUrl} alt={opt.label} className="w-full h-full object-cover" />
                            )}
                          </div>
                          <div className="px-1 py-0.5 text-[10px] text-zinc-100 truncate">
                            {opt.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400">Cường độ</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={config.lutIntensity}
                    onChange={(e) => setConfig((p) => ({ ...p, lutIntensity: Number(e.target.value) }))}
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="font-mono-tabular text-[10px] text-[#E4B872]">
                    {Math.round(config.lutIntensity * 100)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'body_only', label: 'Chỉ thân' },
                      { id: 'all_video', label: 'Toàn video' },
                      { id: 'custom_window', label: 'Tùy chỉnh' },
                    ] as Array<{ id: BatchLutApplyScope; label: string }>
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, lutApplyScope: sc.id }))}
                      className={`h-6 rounded text-[10px] cursor-pointer ${
                        config.lutApplyScope === sc.id
                          ? 'bg-white/20 text-white font-semibold'
                          : 'bg-white/5 text-zinc-400'
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
                <div className="p-1.5 rounded bg-[#0B0C0E] border border-white/10 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-zinc-300">
                    <span className="inline-flex items-center gap-1">
                      <Sliders className="w-2.5 h-2.5 text-[#E4B872]" /> Tinh chỉnh màu
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((p) => ({
                          ...p,
                          lutAdjustments: { exposure: 0, contrast: 0, saturation: 0, temperature: 0 },
                        }))
                      }
                      className="text-zinc-400 hover:text-[#E4B872] cursor-pointer"
                    >
                      Reset 0
                    </button>
                  </div>
                  {(
                    [
                      { key: 'exposure', label: 'EV' },
                      { key: 'contrast', label: 'Tương phản' },
                      { key: 'saturation', label: 'Bão hòa' },
                      { key: 'temperature', label: 'Nhiệt màu' },
                    ] as const
                  ).map((sl) => (
                    <div key={sl.key} className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400 w-14 shrink-0">{sl.label}</span>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={config.lutAdjustments[sl.key]}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setConfig((p) => ({
                            ...p,
                            lutAdjustments: { ...p.lutAdjustments, [sl.key]: val },
                          }));
                        }}
                        className="flex-1 accent-[#D4A359]"
                      />
                      <span className="font-mono-tabular text-[10px] text-zinc-300 w-8 text-right">
                        {config.lutAdjustments[sl.key].toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TRANSITION */}
        {assetTab === 'transition' && (
          <TransitionSettingsEditor
            value={config.transitionSettings}
            onChange={(nextTrans) =>
              setConfig((p) => ({
                ...p,
                transitionSettings: nextTrans,
                transitionCustomizedInSession: true,
              }))
            }
            compact
            title="Chuyển cảnh (Transition)"
            headerActions={
              config.transitionSettings ? (
                <button
                  type="button"
                  onClick={() =>
                    setConfig((p) => ({
                      ...p,
                      transitionSettings: undefined,
                      transitionCustomizedInSession: false,
                    }))
                  }
                  className="h-6 px-2 rounded bg-white/[0.06] border border-white/[0.1] text-[10px] text-zinc-200 cursor-pointer"
                >
                  Theo Profile
                </button>
              ) : undefined
            }
          />
        )}
      </CollapsibleBlock>

      {/* 4. Bộ mẫu cấu hình (.rhythm-preset.json / Drive) */}
      <CollapsibleBlock
        title="4. Bộ mẫu cấu hình (.json)"
        badge={activePresetName || `${savedPresets.length}`}
        defaultOpen={false}
      >
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={() => {
              setPresetNameDraft(
                (prev) =>
                  prev ||
                  activePresetName ||
                  `${config.batchNamePrefix || 'ThienLinh'}_${config.aspectRatio.replace(':', 'x')}`
              );
              setShowSavePresetForm((v) => !v);
            }}
            className="h-7 px-1.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-[10.5px] font-semibold text-white inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <Save className="w-3 h-3 text-[#E4B872]" />
            <span>Lưu</span>
          </button>
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={onQuickDownloadPreset}
            className="h-7 px-1.5 rounded bg-white/[0.05] hover:bg-white/[0.11] text-[10.5px] text-zinc-200 inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <FileDown className="w-3 h-3" />
            <span>.json</span>
          </button>
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={onTriggerImportPresetJson}
            className="h-7 px-1.5 rounded bg-white/[0.05] hover:bg-white/[0.11] text-[10.5px] text-zinc-200 inline-flex items-center justify-center gap-1 cursor-pointer"
          >
            <FileUp className="w-3 h-3" />
            <span>Nạp</span>
          </button>
        </div>

        {showSavePresetForm && (
          <div className="p-2 rounded bg-[#0B0C0E] border border-[#D4A359]/40 space-y-1.5">
            <input
              type="text"
              value={presetNameDraft}
              onChange={(e) => setPresetNameDraft(e.target.value)}
              placeholder="Tên bộ mẫu..."
              className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.12] text-[11px] text-white"
            />
            <input
              type="text"
              value={presetDescDraft}
              onChange={(e) => setPresetDescDraft(e.target.value)}
              placeholder="Ghi chú ngắn..."
              className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] text-[10.5px] text-zinc-200"
            />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSavePresetToLibrary(false)}
                className="flex-1 h-7 rounded bg-white/[0.08] text-[10.5px] font-semibold text-white cursor-pointer"
              >
                Lưu máy
              </button>
              <button
                type="button"
                onClick={() => onSavePresetToLibrary(true)}
                className="flex-1 h-7 rounded bg-[#D4A359] text-[10.5px] font-semibold text-black cursor-pointer"
              >
                Lưu &amp; .json
              </button>
            </div>
          </div>
        )}

        {presetFeedback && (
          <div
            className={`p-2 rounded border text-[10.5px] space-y-1 ${
              presetFeedback.kind === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : presetFeedback.kind === 'warn'
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                : 'bg-red-500/10 border-red-500/35 text-red-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="truncate">{presetFeedback.title}</span>
              <button
                type="button"
                onClick={() => setPresetFeedback(null)}
                className="cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {savedPresets.length > 0 && (
          <div className="max-h-36 overflow-y-auto space-y-1">
            {savedPresets.map((preset) => {
              const isActive = activePresetId === preset.id;
              const isDrive = preset.source === 'drive' || preset.id.startsWith('drv_preset_');
              return (
                <div
                  key={preset.id}
                  className={`p-1.5 rounded border flex items-center justify-between gap-1.5 ${
                    isActive
                      ? 'bg-[#D4A359]/10 border-[#D4A359]/55'
                      : 'bg-[#0B0C0E] border-white/[0.07]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium text-zinc-100 truncate">
                      {preset.name}
                    </div>
                    <div className="text-[9.5px] font-mono-tabular text-zinc-400">
                      {isDrive ? 'Drive' : 'Máy'} · {preset.config.aspectRatio}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onApplySavedPreset(preset)}
                      className="h-6 px-2 rounded bg-white/[0.08] hover:bg-[#D4A359] hover:text-black text-[10px] font-semibold text-white cursor-pointer"
                    >
                      Áp dụng
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadPresetJson(preset)}
                      title="Tải .json"
                      className="w-6 h-6 rounded bg-white/[0.04] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    {!isDrive && (
                      <button
                        type="button"
                        onClick={() => onDeleteSavedPreset(preset)}
                        title="Xóa"
                        className="w-6 h-6 rounded bg-white/[0.04] text-zinc-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CollapsibleBlock>
    </div>
  );
};

export const BatchRhythmConfigPanel = React.memo(BatchRhythmConfigPanelInner);
