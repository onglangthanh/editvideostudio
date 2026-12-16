import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  FolderOpen,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DriveFolderSummary,
  downloadPublicDriveFileBlob,
  listMediaFilesInPublicDriveFolder,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
} from '../../cloud-sync/googleDriveSync';
import { parseCubeLutFile, parseCubeLutText } from '../../color-engine/cubeLutParser';
import type {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  BatchPlanItem,
  BatchRhythmConfig,
} from '../../music-sync/batchRhythmEngine';
import type { SourceVideoAnalysis } from '../../music-sync/types';
import { saveCubeLutToDb } from '../../project-manager/indexedDbStorage';
import { listSuperAssetsFromDb } from '../../super-editor/superDbStorage';
import { getStudioSessionInfo } from '../../template-studio/templateRepository';
import type { AspectRatio, MediaAsset, ProjectState } from '../../types/studio';
import type {
  BrandLogoAsset,
  CubeLutAsset,
  DriveRemoteFileEntry,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../../types/template';
import { createMediaAssetFromFile } from '../../utils/mediaProbe';
import { generateId, roundTime } from '../../utils/timecode';
import {
  applyBatchVideoTemplateToVideo,
  convertLegacyPlanItemToBatchVideoItem,
  deleteBatchVideoTemplateFromDb,
  listBatchProjectRoomsFromDb,
  listBatchVideoTemplatesFromDb,
  saveBatchProjectRoomToDb,
  saveProductionPlanSnapshotToDb,
  subscribeBatchVideoTemplatesChange,
} from '../batchStorage';
import { buildProductionPlanSnapshot, ValidationPools } from '../batchValidation';
import type {
  BatchOverlayLayerItem,
  BatchProjectRoom,
  BatchProjectStatus,
  BatchSceneClip,
  BatchVideoItem,
  BatchVideoTemplate,
  BatchWorkflowStage,
  FootageGroupTag,
  ProductionPlanSnapshot,
} from '../types';
import { BatchProductionPlanView } from './BatchProductionPlanView';
import { BatchRenderExportView } from './BatchRenderExportView';
import { BatchTopToolbar } from './BatchTopToolbar';
import { BatchVideoListPanel } from './BatchVideoListPanel';
import {
  FinishValidationModal,
  SaveVideoTemplateModal,
  VideoTemplateLibraryModal,
} from './BatchVideoTemplateModal';

export type SlotMediaKind =
  | 'footage_replace'
  | 'intro'
  | 'outro'
  | 'overlay'
  | 'voice'
  | 'music'
  | 'lut';

interface SlotTargetRef {
  videoId: string;
  kind: SlotMediaKind;
  sceneId?: string;
  replaceOverlayId?: string;
}

export interface ExternalBatchSeedPayload {
  nonce: number;
  roomName: string;
  videos: BatchVideoItem[];
  defaultAspectRatio?: AspectRatio;
  defaultResolution?: BatchRhythmConfig['exportResolution'];
  extraMedia?: MediaAsset[];
}

interface BatchEditingRoomHostProps {
  project: ProjectState;
  config: BatchRhythmConfig;
  batchPlan: BatchPlanItem[];
  feasibility: {
    feasible: boolean;
    usableVideoCount: number;
    errors: string[];
  };
  sourceVideoAssets: MediaAsset[];
  audioAssets: MediaAsset[];
  videoAnalyses: Record<string, SourceVideoAnalysis>;
  ensureSelectedVideosAnalyzed: () => Promise<Record<string, SourceVideoAnalysis>>;
  onImportMediaAssets: (files: FileList | File[]) => Promise<MediaAsset[]>;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allAvailableLuts: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  onAddedLocalLut: (lut: CubeLutAsset) => void;
  driveServerReady: boolean;
  defaultDriveRootId: string | null;
  proCutPanelNode: React.ReactNode;
  onShuffleProCutPlan: () => void;
  externalBatchSeed?: ExternalBatchSeedPayload | null;
  hideProCutDrawerButton?: boolean;
  onBack?: () => void;
  backLabel?: string;
  modeSlot?: React.ReactNode;
  onOpenProfileVariants?: () => void;
  onNotify?: (msg: string) => void;
}

function createInitialBlankVideo(
  index: number,
  aspectRatio: AspectRatio,
  exportResolution: BatchRhythmConfig['exportResolution'],
  fps: number,
  sourceVideos: MediaAsset[],
  footageGroupMap: Record<string, FootageGroupTag>
): BatchVideoItem {
  const code = `Video ${String(index).padStart(3, '0')}`;
  const firstAsset = sourceVideos[0];
  const srcDur = firstAsset ? Math.max(0.5, firstAsset.duration || 3) : 3;
  const clipDur = Math.min(3, srcDur);

  const initialScenes: BatchSceneClip[] = firstAsset
    ? [
        {
          sceneId: generateId('sc'),
          order: 1,
          sourceAssetId: firstAsset.id,
          sourceName: firstAsset.name,
          sourceType: firstAsset.type === 'image' ? 'image' : 'video',
          sourceOrigin: 'project',
          footageGroup: footageGroupMap[firstAsset.id] ?? 'untagged',
          sourceTotalDuration: srcDur,
          inPoint: 0,
          outPoint: roundTime(clipDur),
          duration: roundTime(clipDur),
          speed: 1,
          loop: false,
          muteOriginalAudio: true,
          volume: 0,
          fit: 'cover',
          transitionIn: 'none',
          transitionDuration: 0,
        },
      ]
    : [];

  return {
    id: generateId('bvid'),
    index,
    code,
    name: `Video_${String(index).padStart(3, '0')}`,
    aspectRatio,
    exportResolution,
    fps,
    profileId: 'manual',
    profileName: 'Thủ công',
    profilePattern: initialScenes.length > 0 ? `${clipDur}` : '3',
    seedVariant: index * 31,
    muteOriginalAudio: true,
    editStatus: 'unedited',
    resourceStatus: initialScenes.length > 0 ? 'ok' : 'missing',
    isCompletedMarked: false,
    thumbnailUrl: firstAsset?.thumbnailUrl,
    scenes: initialScenes,
    intro: {
      enabled: false,
      mode: 'none',
      choiceId: '',
      label: 'Không dùng Intro',
      durationSec: 0,
      sourceMode: 'media',
    },
    outro: {
      enabled: false,
      mode: 'none',
      choiceId: '',
      label: 'Không dùng Outro',
      durationSec: 0,
      sourceScope: 'library',
    },
    title: {
      enabled: false,
      libraryKind: 'title',
      templateId: '',
      templateName: 'Title',
      line1: '',
      line2: '',
      startMode: 'after_intro',
      offsetSec: 0,
      startTime: 0,
      durationSec: 3.5,
      x: 50,
      y: 80,
      scale: 100,
      maxWidthPercent: 78,
      animationPreset: 'slide_up',
    },
    overlays: [],
    voice: {
      enabled: false,
      sourceOrigin: 'none',
      assetDurationSec: 0,
      startTime: 0,
      inPoint: 0,
      outPoint: 0,
      volume: 1,
      muted: false,
      fadeInSec: 0.15,
      fadeOutSec: 0.2,
    },
    music: {
      enabled: false,
      choiceId: '',
      label: 'Không dùng nhạc nền',
      sourceOrigin: 'project',
      assetDurationSec: 0,
      timelineMode: 'full_video',
      startTime: 0,
      endTime: 10,
      inPoint: 0,
      outPoint: 10,
      volume: 0.85,
      fadeInSec: 0.3,
      fadeOutSec: 0.6,
      shortPolicy: 'loop',
      autoSmartTrim: true,
    },
    lut: {
      enabled: false,
      choiceId: '',
      label: 'Không dùng LUT',
      sourceType: 'builtin',
      lutId: '',
      intensity: 0.75,
      applyScope: 'body_only',
      startTime: 0,
      endMode: 'to_end',
      endTime: 10,
      adjustments: { exposure: 0, contrast: 0, saturation: 0, temperature: 0 },
    },
    endingTransition: 'none',
    endingDurationSec: 0.5,
    extraCustomClips: [],
    updatedAt: Date.now(),
  };
}

export const BatchEditingRoomHost: React.FC<BatchEditingRoomHostProps> = ({
  project,
  config,
  batchPlan,
  feasibility,
  sourceVideoAssets,
  audioAssets,
  videoAnalyses,
  ensureSelectedVideosAnalyzed,
  onImportMediaAssets,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  allAvailableLuts,
  sharedConfig,
  brandLogos,
  titleTemplates,
  onAddedLocalLut,
  driveServerReady,
  defaultDriveRootId,
  proCutPanelNode,
  onShuffleProCutPlan,
  externalBatchSeed,
  hideProCutDrawerButton = false,
  onBack,
  backLabel,
  modeSlot,
  onOpenProfileVariants,
  onNotify,
}) => {
  const sessionInfo = getStudioSessionInfo();

  const [room, setRoom] = useState<BatchProjectRoom>(() => ({
    id: generateId('batch_room'),
    name: config.batchNamePrefix || 'Dự án Batch mới',
    status: 'editing',
    workflowStage: 'editing_room',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    defaultAspectRatio: config.aspectRatio,
    defaultResolution: config.exportResolution,
    footageGroupMap: {},
    videos: [],
    legacyConfigSnapshot: config,
  }));

  const [roomHydrated, setRoomHydrated] = useState(false);
  const [extraMediaAssets, setExtraMediaAssets] = useState<MediaAsset[]>([]);
  const [superAssetsMedia, setSuperAssetsMedia] = useState<MediaAsset[]>([]);
  const [expandedVideoId, setExpandedVideoId] = useState<string | null>(null);
  const [selectedBulkVideoIds, setSelectedBulkVideoIds] = useState<string[]>([]);
  const [proCutDrawerOpen, setProCutDrawerOpen] = useState<boolean>(false);
  const [generatingFromProCut, setGeneratingFromProCut] = useState<boolean>(false);

  // Save status & Undo/Redo stacks
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [undoPast, setUndoPast] = useState<BatchProjectRoom[]>([]);
  const [undoFuture, setUndoFuture] = useState<BatchProjectRoom[]>([]);
  const roomRef = useRef<BatchProjectRoom>(room);
  roomRef.current = room;

  // Video Templates + Modals
  const [videoTemplates, setVideoTemplates] = useState<BatchVideoTemplate[]>([]);
  const [saveTemplateTargetVideo, setSaveTemplateTargetVideo] =
    useState<BatchVideoItem | null>(null);
  const [templateLibraryTargetVideo, setTemplateLibraryTargetVideo] =
    useState<BatchVideoItem | null>(null);
  const [showTemplateLibraryModal, setShowTemplateLibraryModal] = useState(false);
  const [finishModalSnapshot, setFinishModalSnapshot] =
    useState<ProductionPlanSnapshot | null>(null);
  const [approvedSnapshot, setApprovedSnapshot] =
    useState<ProductionPlanSnapshot | null>(null);

  // Targeted slot upload / Drive state
  const slotTargetRef = useRef<SlotTargetRef | null>(null);
  const slotMediaUploadRef = useRef<HTMLInputElement>(null);
  const slotAudioUploadRef = useRef<HTMLInputElement>(null);
  const slotLutUploadRef = useRef<HTMLInputElement>(null);

  const [driveModalTarget, setDriveModalTarget] = useState<SlotTargetRef | null>(null);
  const [driveFolders, setDriveFolders] = useState<DriveFolderSummary[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveRemoteFileEntry[]>([]);
  const [driveSelectedFolder, setDriveSelectedFolder] =
    useState<DriveFolderSummary | null>(null);
  const [driveFolderStack, setDriveFolderStack] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [driveUrlDraft, setDriveUrlDraft] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveDownloadingFileId, setDriveDownloadingFileId] = useState<string | null>(
    null
  );
  const [driveError, setDriveError] = useState<string | null>(null);

  // Load persisted Batch room, Super Assets, and Video Templates on mount
  useEffect(() => {
    let mounted = true;
    void Promise.all([
      listBatchProjectRoomsFromDb().catch(() => [] as BatchProjectRoom[]),
      listSuperAssetsFromDb().catch(() => []),
      listBatchVideoTemplatesFromDb().catch(() => [] as BatchVideoTemplate[]),
    ]).then(([rooms, superAssets, tpls]) => {
      if (!mounted) return;
      setVideoTemplates(tpls);

      const groupMapAdditions: Record<string, FootageGroupTag> = {};
      const convertedSuperMedia: MediaAsset[] = [];
      for (const sa of superAssets) {
        if (sa.group) groupMapAdditions[sa.id] = sa.group;
        if (sa.objectUrl || sa.blob) {
          convertedSuperMedia.push({
            id: sa.id,
            name: sa.name,
            type: sa.mimeType?.startsWith('image/') ? 'image' : 'video',
            mimeType: sa.mimeType || 'video/mp4',
            size: sa.size || 0,
            duration: sa.duration || 4,
            width: sa.width,
            height: sa.height,
            thumbnailUrl: sa.thumbnailUrl,
            objectUrl: sa.objectUrl || (sa.blob ? URL.createObjectURL(sa.blob) : ''),
            blob: sa.blob,
            createdAt: sa.createdAt || Date.now(),
          });
        }
      }
      setSuperAssetsMedia(convertedSuperMedia);

      if (rooms.length > 0 && lastExternalSeedNonceRef.current === null) {
        const latest = rooms[0];
        setRoom({
          ...latest,
          workflowStage:
            latest.workflowStage === 'render_export'
              ? 'production_plan'
              : latest.workflowStage || 'editing_room',
          footageGroupMap: {
            ...groupMapAdditions,
            ...(latest.footageGroupMap || {}),
          },
        });
        if (latest.videos[0]) {
          setExpandedVideoId(latest.videos[0].id);
        }
        setLastSavedAt(latest.updatedAt || Date.now());
      } else {
        setRoom((prev) => ({
          ...prev,
          footageGroupMap: {
            ...groupMapAdditions,
            ...prev.footageGroupMap,
          },
        }));
        if (!externalBatchSeed?.videos?.length && !hideProCutDrawerButton) {
          setProCutDrawerOpen(true);
        }
      }
      setRoomHydrated(true);
    });

    const unsubTpls = subscribeBatchVideoTemplatesChange(() => {
      void listBatchVideoTemplatesFromDb()
        .then((tpls) => {
          if (mounted) setVideoTemplates(tpls);
        })
        .catch(() => {});
    });

    return () => {
      mounted = false;
      unsubTpls();
    };
  }, [externalBatchSeed?.videos?.length, hideProCutDrawerButton]);

  // Apply external concrete batch seed from Super Editor / Batch Resource Mixer
  const lastExternalSeedNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!externalBatchSeed || externalBatchSeed.videos.length === 0) return;
    if (lastExternalSeedNonceRef.current === externalBatchSeed.nonce) return;
    lastExternalSeedNonceRef.current = externalBatchSeed.nonce;
    if (externalBatchSeed.extraMedia && externalBatchSeed.extraMedia.length > 0) {
      setExtraMediaAssets((prev) => {
        const ids = new Set(prev.map((m) => m.id));
        const added = externalBatchSeed.extraMedia!.filter((m) => !ids.has(m.id));
        return added.length > 0 ? [...added, ...prev] : prev;
      });
    }
    setRoom((prev) => ({
      ...prev,
      name: externalBatchSeed.roomName || prev.name,
      status: 'editing',
      workflowStage: 'editing_room',
      defaultAspectRatio: externalBatchSeed.defaultAspectRatio ?? prev.defaultAspectRatio,
      defaultResolution: externalBatchSeed.defaultResolution ?? prev.defaultResolution,
      approvedPlanSnapshotId: undefined,
      videos: externalBatchSeed.videos,
      updatedAt: Date.now(),
    }));
    setExpandedVideoId(externalBatchSeed.videos[0]?.id ?? null);
    setSelectedBulkVideoIds([]);
    setApprovedSnapshot(null);
    setProCutDrawerOpen(false);
    setSaveStatus('unsaved');
  }, [externalBatchSeed]);

  // 1.2s debounced Autosave to IndexedDB
  useEffect(() => {
    if (!roomHydrated || saveStatus !== 'unsaved') return;
    const timer = window.setTimeout(() => {
      setSaveStatus('saving');
      void saveBatchProjectRoomToDb(roomRef.current)
        .then(() => {
          setSaveStatus('saved');
          setLastSavedAt(Date.now());
        })
        .catch(() => {
          setSaveStatus('unsaved');
        });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [room, roomHydrated, saveStatus]);

  // Unified Media Lookup across project videos, audios, super assets, pools, and inline uploads
  const combinedSourceVideos = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const v of sourceVideoAssets) map.set(v.id, v);
    for (const v of superAssetsMedia) if (!map.has(v.id)) map.set(v.id, v);
    for (const v of extraMediaAssets) {
      if (v.type === 'video' || v.type === 'image') map.set(v.id, v);
    }
    return Array.from(map.values());
  }, [sourceVideoAssets, superAssetsMedia, extraMediaAssets]);

  // Auto-sync Pro Cut room.videos whenever batchPlan / config.videoCount / profile choices change
  const lastProCutSyncSigRef = useRef<string | null>(null);
  const proCutSyncSig = useMemo(() => {
    if (externalBatchSeed) return '';
    return JSON.stringify({
      videoCount: config.videoCount,
      profileMode: config.profileMode,
      selectedProfileIds: config.selectedProfileIds,
      prefer25to45Profiles: config.prefer25to45Profiles,
      aspectRatio: config.aspectRatio,
      exportResolution: config.exportResolution,
      planSummary: batchPlan.map(
        (p) =>
          `${p.itemId}:${p.profile.profile.id}:${p.totalDuration}:${p.profile.parsed.effectiveDurations.join(',')}`
      ),
    });
  }, [
    batchPlan,
    config.aspectRatio,
    config.exportResolution,
    config.prefer25to45Profiles,
    config.profileMode,
    config.selectedProfileIds,
    config.videoCount,
    externalBatchSeed,
  ]);

  useEffect(() => {
    if (externalBatchSeed || !roomHydrated || batchPlan.length === 0) return;

    const currentVideos = roomRef.current.videos;
    const isInitial = lastProCutSyncSigRef.current === null;

    if (isInitial) {
      if (currentVideos.length === batchPlan.length && currentVideos.length > 0) {
        lastProCutSyncSigRef.current = proCutSyncSig;
        return;
      }
    } else if (lastProCutSyncSigRef.current === proCutSyncSig) {
      return;
    }

    lastProCutSyncSigRef.current = proCutSyncSig;

    const allUnedited = currentVideos.every(
      (v) => v.editStatus === 'unedited' && !v.isCompletedMarked
    );

    const convertedList: BatchVideoItem[] = batchPlan.map((item, idx) => {
      const existing = !allUnedited ? currentVideos[idx] : undefined;
      if (
        existing &&
        (existing.editStatus !== 'unedited' || existing.isCompletedMarked)
      ) {
        const newIdx = idx + 1;
        return {
          ...existing,
          index: newIdx,
          code: `Video ${String(newIdx).padStart(3, '0')}`,
        };
      }
      const converted = convertLegacyPlanItemToBatchVideoItem({
        item,
        config,
        sourceVideos: combinedSourceVideos,
        videoAnalyses,
        footageGroupMap: roomRef.current.footageGroupMap,
        overlayPool,
        musicPool,
        lutPool,
        fpsFallback: project.fps || 30,
      });
      const newIdx = idx + 1;
      return {
        ...converted,
        index: newIdx,
        code: `Video ${String(newIdx).padStart(3, '0')}`,
      };
    });

    setRoom((prev) => ({
      ...prev,
      defaultAspectRatio: config.aspectRatio,
      defaultResolution: config.exportResolution,
      legacyConfigSnapshot: config,
      approvedPlanSnapshotId: undefined,
      videos: convertedList,
      updatedAt: Date.now(),
    }));
    setExpandedVideoId((prevExp) =>
      prevExp && convertedList.some((v) => v.id === prevExp)
        ? prevExp
        : convertedList[0]?.id ?? null
    );
    setApprovedSnapshot(null);
    setSaveStatus('unsaved');
  }, [
    batchPlan,
    combinedSourceVideos,
    config,
    externalBatchSeed,
    lutPool,
    musicPool,
    overlayPool,
    proCutSyncSig,
    project.fps,
    roomHydrated,
    videoAnalyses,
  ]);

  const combinedAudioAssets = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const a of audioAssets) map.set(a.id, a);
    for (const a of extraMediaAssets) {
      if (a.type === 'audio') map.set(a.id, a);
    }
    return Array.from(map.values());
  }, [audioAssets, extraMediaAssets]);

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const m of project.media) map.set(m.id, m);
    for (const m of combinedSourceVideos) map.set(m.id, m);
    for (const m of combinedAudioAssets) map.set(m.id, m);
    for (const m of extraMediaAssets) map.set(m.id, m);
    for (const o of introPool) {
      if (o.mediaAsset) map.set(o.mediaAsset.id, o.mediaAsset);
    }
    for (const o of outroPool) {
      if (o.mediaAsset) map.set(o.mediaAsset.id, o.mediaAsset);
    }
    for (const o of overlayPool) {
      if (o.mediaAsset) map.set(o.mediaAsset.id, o.mediaAsset);
    }
    for (const o of musicPool) {
      if (o.mediaAsset) map.set(o.mediaAsset.id, o.mediaAsset);
    }
    return map;
  }, [
    project.media,
    combinedSourceVideos,
    combinedAudioAssets,
    extraMediaAssets,
    introPool,
    outroPool,
    overlayPool,
    musicPool,
  ]);

  const validationPools = useMemo<ValidationPools>(
    () => ({
      mediaById,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      allLuts: allAvailableLuts,
    }),
    [mediaById, introPool, outroPool, musicPool, overlayPool, lutPool, allAvailableLuts]
  );

  // Live snapshot summary for Top Toolbar counts & Production Plan Stage
  const liveSnapshot = useMemo(
    () => buildProductionPlanSnapshot(room, validationPools),
    [room, validationPools]
  );

  const readyCount = useMemo(
    () => room.videos.filter((v) => v.isCompletedMarked).length,
    [room.videos]
  );

  const cloneRoomSnapshot = useCallback((snapshot: BatchProjectRoom): BatchProjectRoom => {
    if (typeof structuredClone === 'function') {
      try {
        return structuredClone(snapshot);
      } catch {
        // Fallback if any non-cloneable ref is present
      }
    }
    return JSON.parse(JSON.stringify(snapshot)) as BatchProjectRoom;
  }, []);

  // Helper to push Undo state cleanly before mutations
  const commitRoomMutation = useCallback(
    (updater: (prev: BatchProjectRoom) => BatchProjectRoom, recordUndo = true) => {
      setRoom((prev) => {
        if (recordUndo) {
          const snap = cloneRoomSnapshot(prev);
          setUndoPast((past) => [...past.slice(-29), snap]);
          setUndoFuture([]);
        }
        const next = updater(prev);
        return {
          ...next,
          updatedAt: Date.now(),
        };
      });
      setSaveStatus('unsaved');
    },
    [cloneRoomSnapshot]
  );

  const handleUndo = useCallback(() => {
    setUndoPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setUndoFuture((fut) => [
        cloneRoomSnapshot(roomRef.current),
        ...fut.slice(0, 29),
      ]);
      setRoom(previous);
      setSaveStatus('unsaved');
      return past.slice(0, -1);
    });
  }, [cloneRoomSnapshot]);

  const handleRedo = useCallback(() => {
    setUndoFuture((fut) => {
      if (fut.length === 0) return fut;
      const [nextState, ...rest] = fut;
      setUndoPast((past) => [
        ...past.slice(-29),
        cloneRoomSnapshot(roomRef.current),
      ]);
      setRoom(nextState);
      setSaveStatus('unsaved');
      return rest;
    });
  }, [cloneRoomSnapshot]);

  // Keyboard shortcuts Ctrl+Z / Ctrl+Shift+Z inside Editing Room
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (roomRef.current.workflowStage !== 'editing_room') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleChangeVideo = useCallback(
    (
      videoId: string,
      updater: (prev: BatchVideoItem) => BatchVideoItem,
      options?: { recordUndo?: boolean }
    ) => {
      commitRoomMutation(
        (prev) => ({
          ...prev,
          approvedPlanSnapshotId: undefined,
          videos: prev.videos.map((v) => (v.id === videoId ? updater(v) : v)),
        }),
        options?.recordUndo ?? true
      );
    },
    [commitRoomMutation]
  );

  const handleSetFootageGroup = useCallback(
    (assetId: string, group: FootageGroupTag) => {
      commitRoomMutation((prev) => ({
        ...prev,
        footageGroupMap: { ...prev.footageGroupMap, [assetId]: group },
        videos: prev.videos.map((v) => ({
          ...v,
          scenes: v.scenes.map((sc) =>
            sc.sourceAssetId === assetId ? { ...sc, footageGroup: group } : sc
          ),
        })),
      }));
    },
    [commitRoomMutation]
  );

  const handleAddBlankVideo = useCallback(() => {
    const nextIdx =
      roomRef.current.videos.reduce((m, v) => Math.max(m, v.index), 0) + 1;
    const newVid = createInitialBlankVideo(
      nextIdx,
      roomRef.current.defaultAspectRatio || config.aspectRatio,
      roomRef.current.defaultResolution || config.exportResolution,
      project.fps || 30,
      combinedSourceVideos,
      roomRef.current.footageGroupMap
    );
    commitRoomMutation((prev) => ({
      ...prev,
      videos: [...prev.videos, newVid],
    }));
    setExpandedVideoId(newVid.id);
    onNotify?.(`Đã thêm ${newVid.code} vào Phòng biên tập.`);
  }, [
    config.aspectRatio,
    config.exportResolution,
    project.fps,
    combinedSourceVideos,
    commitRoomMutation,
    onNotify,
  ]);

  const handleDuplicateVideo = useCallback(
    (videoId: string) => {
      const target = roomRef.current.videos.find((v) => v.id === videoId);
      if (!target) return;
      const nextIdx =
        roomRef.current.videos.reduce((m, v) => Math.max(m, v.index), 0) + 1;
      const cloned = JSON.parse(JSON.stringify(target)) as BatchVideoItem;
      const duplicate: BatchVideoItem = {
        ...cloned,
        id: generateId('bvid'),
        index: nextIdx,
        code: `Video ${String(nextIdx).padStart(3, '0')}`,
        name: `${target.name}_copy`,
        isCompletedMarked: false,
        scenes: cloned.scenes.map((s) => ({ ...s, sceneId: generateId('sc') })),
        overlays: cloned.overlays.map((o) => ({ ...o, id: generateId('ovl') })),
        updatedAt: Date.now(),
      };
      commitRoomMutation((prev) => ({
        ...prev,
        videos: [...prev.videos, duplicate],
      }));
      setExpandedVideoId(duplicate.id);
      onNotify?.(`Đã nhân bản thành ${duplicate.code}.`);
    },
    [commitRoomMutation, onNotify]
  );

  const handleDeleteVideo = useCallback(
    (videoId: string) => {
      const target = roomRef.current.videos.find((v) => v.id === videoId);
      commitRoomMutation((prev) => ({
        ...prev,
        videos: prev.videos.filter((v) => v.id !== videoId),
      }));
      setSelectedBulkVideoIds((ids) => ids.filter((id) => id !== videoId));
      if (expandedVideoId === videoId) setExpandedVideoId(null);
      if (target) onNotify?.(`Đã xóa ${target.code} khỏi danh sách Batch.`);
    },
    [commitRoomMutation, expandedVideoId, onNotify]
  );

  // Generate independent BatchVideoItems from Pro Cut engine
  const handleGenerateFromProCut = async (mode: 'replace' | 'append') => {
    if (batchPlan.length === 0) {
      onNotify?.('Danh sách kế hoạch Pro Cut đang trống. Hãy chọn Video nguồn & Profile.');
      return;
    }
    setGeneratingFromProCut(true);
    try {
      const analyses = await ensureSelectedVideosAnalyzed().catch(
        () => videoAnalyses
      );
      const startIndexOffset =
        mode === 'append'
          ? roomRef.current.videos.reduce((m, v) => Math.max(m, v.index), 0)
          : 0;

      const created: BatchVideoItem[] = batchPlan.map((item, idx) => {
        const converted = convertLegacyPlanItemToBatchVideoItem({
          item,
          config,
          sourceVideos: combinedSourceVideos,
          videoAnalyses: analyses,
          footageGroupMap: roomRef.current.footageGroupMap,
          overlayPool,
          musicPool,
          lutPool,
          fpsFallback: project.fps || 30,
        });
        const newIdx = startIndexOffset + idx + 1;
        return {
          ...converted,
          index: newIdx,
          code: `Video ${String(newIdx).padStart(3, '0')}`,
          name:
            mode === 'append'
              ? `${converted.name}_${newIdx}`
              : converted.name,
        };
      });

      commitRoomMutation((prev) => ({
        ...prev,
        name: prev.name || config.batchNamePrefix || 'Dự án Batch mới',
        defaultAspectRatio: config.aspectRatio,
        defaultResolution: config.exportResolution,
        legacyConfigSnapshot: config,
        videos: mode === 'replace' ? created : [...prev.videos, ...created],
      }));

      if (mode === 'replace') {
        lastProCutSyncSigRef.current = proCutSyncSig;
      }
      if (created[0]) setExpandedVideoId(created[0].id);
      setProCutDrawerOpen(false);
      onNotify?.(
        mode === 'replace'
          ? `Đã sinh ${created.length} video độc lập từ Pro Cut vào Phòng biên tập.`
          : `Đã thêm ${created.length} video từ Pro Cut vào danh sách.`
      );
    } finally {
      setGeneratingFromProCut(false);
    }
  };

  // Apply uploaded or Drive-downloaded asset directly into an individual video's slot
  const applyAssetIntoVideoSlot = useCallback(
    (target: SlotTargetRef, asset: MediaAsset) => {
      setExtraMediaAssets((prev) =>
        prev.some((m) => m.id === asset.id) ? prev : [asset, ...prev]
      );
      handleChangeVideo(target.videoId, (prev) => {
        if (target.kind === 'footage_replace' && target.sceneId) {
          const srcDur = Math.max(0.4, asset.duration || 4);
          return {
            ...prev,
            editStatus: 'edited',
            isCompletedMarked: false,
            scenes: prev.scenes.map((sc) => {
              if (sc.sceneId !== target.sceneId) return sc;
              const targetSlotDur = sc.duration;
              const isShort = asset.type === 'video' && srcDur < targetSlotDur - 0.08;
              return {
                ...sc,
                sourceAssetId: asset.id,
                sourceName: asset.name,
                sourceType: asset.type === 'image' ? 'image' : 'video',
                sourceOrigin: asset.id.startsWith('drv_') ? 'drive' : 'local',
                sourceTotalDuration: srcDur,
                inPoint: 0,
                outPoint: roundTime(Math.min(srcDur, targetSlotDur)),
                loop: isShort,
                replacedByUser: true,
                shortFootageWarning: isShort
                  ? `Footage (${srcDur.toFixed(1)}s) ngắn hơn cảnh (${targetSlotDur.toFixed(1)}s)`
                  : undefined,
              };
            }),
            updatedAt: Date.now(),
          };
        }

        if (target.kind === 'intro') {
          const dur = Math.max(0.5, Math.min(20, asset.duration || 3.5));
          return {
            ...prev,
            editStatus: 'edited',
            isCompletedMarked: false,
            intro: {
              ...prev.intro,
              enabled: true,
              mode: 'local',
              sourceMode: 'media',
              choiceId: `local_intro:${asset.id}`,
              label: asset.name,
              durationSec: roundTime(dur),
              localAssetId: asset.id,
            },
            updatedAt: Date.now(),
          };
        }

        if (target.kind === 'outro') {
          const dur = Math.max(0.5, Math.min(20, asset.duration || 4));
          return {
            ...prev,
            editStatus: 'edited',
            isCompletedMarked: false,
            outro: {
              ...prev.outro,
              enabled: true,
              mode: 'manual',
              sourceScope: 'local',
              choiceId: `local_outro:${asset.id}`,
              label: asset.name,
              durationSec: roundTime(dur),
              localAssetId: asset.id,
            },
            updatedAt: Date.now(),
          };
        }

        if (target.kind === 'overlay') {
          const maxOrder = prev.overlays.reduce(
            (m, o, i) => Math.max(m, o.layerOrder ?? i + 1),
            0
          );
          if (
            target.replaceOverlayId &&
            prev.overlays.some((o) => o.id === target.replaceOverlayId)
          ) {
            return {
              ...prev,
              editStatus: 'edited',
              isCompletedMarked: false,
              overlays: prev.overlays.map((o) =>
                o.id === target.replaceOverlayId
                  ? {
                      ...o,
                      choiceId: `media_ov:${asset.id}`,
                      label: asset.name,
                      sourceType: asset.id.startsWith('drv_') ? 'drive_media' : 'local',
                      mediaId: asset.id,
                      durationSec: roundTime(Math.max(1, asset.duration || o.durationSec || 5)),
                      displayMode: 'overlay',
                      templateInstance: undefined,
                      enabled: true,
                    }
                  : o
              ),
              updatedAt: Date.now(),
            };
          }
          const ovItem: BatchOverlayLayerItem = {
            id: generateId('ovl'),
            choiceId: `media_ov:${asset.id}`,
            label: asset.name,
            sourceType: asset.id.startsWith('drv_') ? 'drive_media' : 'local',
            mediaId: asset.id,
            startTime: prev.intro.enabled ? prev.intro.durationSec : 0,
            durationSec: roundTime(Math.max(1, asset.duration || 5)),
            x: 50,
            y: 50,
            scale: 100,
            opacity: 0.9,
            blendMode: 'screen',
            rotation: 0,
            fadeInSec: 0.2,
            fadeOutSec: 0.2,
            endHandling: 'stop_before_outro',
            displayMode: 'overlay',
            layerOrder: maxOrder + 1,
            enabled: true,
          };
          return {
            ...prev,
            editStatus: 'edited',
            isCompletedMarked: false,
            overlays: [...prev.overlays, ovItem],
            updatedAt: Date.now(),
          };
        }

        if (target.kind === 'voice') {
          const dur = Math.max(0.5, asset.duration || 5);
          return {
            ...prev,
            editStatus: 'edited',
            isCompletedMarked: false,
            voice: {
              enabled: true,
              sourceOrigin: asset.id.startsWith('drv_') ? 'drive' : 'local',
              mediaId: asset.id,
              assetName: asset.name,
              assetDurationSec: dur,
              startTime: prev.intro.enabled ? prev.intro.durationSec : 0,
              inPoint: 0,
              outPoint: roundTime(dur),
              volume: 1,
              muted: false,
              fadeInSec: 0.15,
              fadeOutSec: 0.2,
            },
            updatedAt: Date.now(),
          };
        }

        if (target.kind === 'music') {
          const dur = Math.max(1, asset.duration || 20);
          return {
            ...prev,
            editStatus: 'edited',
            isCompletedMarked: false,
            music: {
              ...prev.music,
              enabled: true,
              sourceOrigin: asset.id.startsWith('drv_') ? 'drive' : 'local',
              choiceId: `media:${asset.id}`,
              label: asset.name,
              mediaId: asset.id,
              assetDurationSec: dur,
              inPoint: 0,
              outPoint: roundTime(dur),
            },
            updatedAt: Date.now(),
          };
        }

        return prev;
      });
    },
    [handleChangeVideo]
  );

  const handleTriggerUploadForSlot = useCallback(
    (kind: SlotMediaKind, extraSceneId?: string, replaceOverlayId?: string) => {
      const targetVideoId = expandedVideoId || roomRef.current.videos[0]?.id;
      if (!targetVideoId) return;
      slotTargetRef.current = {
        videoId: targetVideoId,
        kind,
        sceneId: extraSceneId,
        replaceOverlayId,
      };
      if (kind === 'voice' || kind === 'music') {
        slotAudioUploadRef.current?.click();
      } else if (kind === 'lut') {
        slotLutUploadRef.current?.click();
      } else {
        slotMediaUploadRef.current?.click();
      }
    },
    [expandedVideoId]
  );

  const handleSlotMediaFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = slotTargetRef.current;
    if (!file || !target) return;
    try {
      const imported = await onImportMediaAssets([file]);
      const asset = imported[0] ?? (await createMediaAssetFromFile(file, true));
      applyAssetIntoVideoSlot(target, asset);
      onNotify?.(`Đã gắn "${asset.name}" cho ${target.kind}.`);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Không thể đọc tệp đã chọn.'
      );
    }
  };

  const handleSlotAudioFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = slotTargetRef.current;
    if (!file || !target) return;
    try {
      const imported = await onImportMediaAssets([file]);
      const asset = imported[0] ?? (await createMediaAssetFromFile(file, true));
      applyAssetIntoVideoSlot(target, asset);
      onNotify?.(`Đã gắn âm thanh "${asset.name}".`);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Không thể đọc tệp âm thanh.'
      );
    }
  };

  const handleSlotLutFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = slotTargetRef.current;
    if (!file || !target) return;
    try {
      const lut = await parseCubeLutFile(file);
      await saveCubeLutToDb(lut).catch(() => {});
      onAddedLocalLut(lut);
      handleChangeVideo(target.videoId, (prev) => ({
        ...prev,
        editStatus: 'edited',
        isCompletedMarked: false,
        lut: {
          ...prev.lut,
          enabled: true,
          choiceId: lut.id,
          label: lut.name,
          sourceType: 'local',
          lutId: lut.id,
        },
        updatedAt: Date.now(),
      }));
      onNotify?.(`Đã áp LUT "${lut.name}" cho video.`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'File .cube không hợp lệ.');
    }
  };

  // Targeted Google Drive Folder + File Picker for individual video slots
  const fetchDriveFoldersAndFiles = useCallback(
    async (folderId: string, kind: SlotMediaKind, search?: string) => {
      setDriveLoading(true);
      setDriveError(null);
      try {
        const driveKind =
          kind === 'voice'
            ? 'music'
            : kind === 'footage_replace'
            ? 'all'
            : kind;
        const [subFolders, files] = await Promise.all([
          listPublicDriveFolders({ parentId: folderId, search }).catch(
            () => [] as DriveFolderSummary[]
          ),
          listMediaFilesInPublicDriveFolder(folderId, driveKind).catch(
            () => [] as DriveRemoteFileEntry[]
          ),
        ]);
        setDriveFolders(subFolders);
        setDriveFiles(files);
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Không thể tải dữ liệu từ Google Drive.'
        );
      } finally {
        setDriveLoading(false);
      }
    },
    []
  );

  const handleOpenDriveForSlot = useCallback(
    (kind: SlotMediaKind, extraSceneId?: string, replaceOverlayId?: string) => {
      const targetVideoId = expandedVideoId || roomRef.current.videos[0]?.id;
      if (!targetVideoId) return;
      const target: SlotTargetRef = {
        videoId: targetVideoId,
        kind,
        sceneId: extraSceneId,
        replaceOverlayId,
      };
      setDriveModalTarget(target);
      setDriveFolderStack([]);
      setDriveSelectedFolder(null);
      setDriveSearch('');
      setDriveUrlDraft('');
      setDriveFiles([]);
      setDriveError(null);
      if (defaultDriveRootId) {
        void fetchDriveFoldersAndFiles(defaultDriveRootId, kind);
      } else {
        setDriveFolders([]);
      }
    },
    [expandedVideoId, defaultDriveRootId, fetchDriveFoldersAndFiles]
  );

  const handlePickDriveFile = async (entry: DriveRemoteFileEntry) => {
    if (!driveModalTarget) return;
    setDriveDownloadingFileId(entry.id);
    setDriveError(null);
    try {
      const blob = await downloadPublicDriveFileBlob(
        entry.id,
        undefined,
        entry.size
      );
      if (driveModalTarget.kind === 'lut') {
        const text = await blob.text();
        const parsed = parseCubeLutText(text, entry.name, blob.size);
        const lut: CubeLutAsset = { ...parsed, id: `drv_lut_${entry.id}` };
        await saveCubeLutToDb(lut).catch(() => {});
        onAddedLocalLut(lut);
        handleChangeVideo(driveModalTarget.videoId, (prev) => ({
          ...prev,
          editStatus: 'edited',
          isCompletedMarked: false,
          lut: {
            ...prev.lut,
            enabled: true,
            choiceId: lut.id,
            label: lut.name,
            sourceType: 'drive_lut',
            lutId: lut.id,
          },
          updatedAt: Date.now(),
        }));
      } else {
        const lower = entry.name.toLowerCase();
        const mime = lower.endsWith('.mov')
          ? 'video/quicktime'
          : entry.mimeType || blob.type || 'application/octet-stream';
        const file = new File([blob], entry.name, { type: mime });
        const rawAsset = await createMediaAssetFromFile(file, true);
        const fixedAsset: MediaAsset = {
          ...rawAsset,
          id: `drv_${driveModalTarget.kind}_${entry.id}`,
        };
        applyAssetIntoVideoSlot(driveModalTarget, fixedAsset);
      }
      onNotify?.(`Đã tải & gắn "${entry.name}" từ Google Drive.`);
      setDriveModalTarget(null);
    } catch (err) {
      setDriveError(
        err instanceof Error ? err.message : 'Không thể tải tệp từ Google Drive.'
      );
    } finally {
      setDriveDownloadingFileId(null);
    }
  };

  // Manual Save & Stage Transitions
  const handleManualSave = useCallback(async () => {
    setSaveStatus('saving');
    await saveBatchProjectRoomToDb(roomRef.current);
    setSaveStatus('saved');
    setLastSavedAt(Date.now());
    onNotify?.('Đã lưu dự án Batch vào thiết bị.');
  }, [onNotify]);

  const handleFinishClick = useCallback(() => {
    if (roomRef.current.videos.length === 0) {
      onNotify?.('Chưa có Video nào để lập Kế hoạch sản xuất.');
      return;
    }
    const snap = buildProductionPlanSnapshot(roomRef.current, validationPools);
    setFinishModalSnapshot(snap);
  }, [validationPools, onNotify]);

  const handleConfirmProceedToPlan = useCallback(() => {
    setFinishModalSnapshot(null);
    commitRoomMutation(
      (prev) => ({
        ...prev,
        status: 'ready_for_plan',
        workflowStage: 'production_plan',
      }),
      false
    );
  }, [commitRoomMutation]);

  const handleConfirmAndStartRender = useCallback(
    async (approved: ProductionPlanSnapshot) => {
      await saveProductionPlanSnapshotToDb(approved);
      setApprovedSnapshot(approved);
      commitRoomMutation(
        (prev) => ({
          ...prev,
          status: 'plan_approved',
          workflowStage: 'render_export',
          approvedPlanSnapshotId: approved.snapshotId,
        }),
        false
      );
      onNotify?.('Đã duyệt Kế hoạch sản xuất. Sẵn sàng Render hàng loạt!');
    },
    [commitRoomMutation, onNotify]
  );

  const handleBatchStatusFromRender = useCallback(
    (nextStatus: BatchProjectStatus) => {
      commitRoomMutation((prev) => ({ ...prev, status: nextStatus }), false);
    },
    [commitRoomMutation]
  );

  // Template Library Apply
  const handleApplyTemplateToVideo = useCallback(
    (tpl: BatchVideoTemplate, videoId: string) => {
      handleChangeVideo(videoId, (prev) =>
        applyBatchVideoTemplateToVideo({
          template: tpl,
          targetVideo: prev,
          sourceVideos: combinedSourceVideos,
          footageGroupMap: roomRef.current.footageGroupMap,
        })
      );
      onNotify?.(`Đã áp dụng Mẫu "${tpl.name}".`);
    },
    [handleChangeVideo, combinedSourceVideos, onNotify]
  );

  const handleApplyTemplateBulk = useCallback(
    (tpl: BatchVideoTemplate, scope: 'selected' | 'all') => {
      const targetIds = new Set(
        scope === 'selected'
          ? selectedBulkVideoIds
          : roomRef.current.videos.map((v) => v.id)
      );
      if (targetIds.size === 0) return;
      commitRoomMutation((prev) => ({
        ...prev,
        videos: prev.videos.map((v) =>
          targetIds.has(v.id)
            ? applyBatchVideoTemplateToVideo({
                template: tpl,
                targetVideo: v,
                sourceVideos: combinedSourceVideos,
                footageGroupMap: prev.footageGroupMap,
              })
            : v
        ),
      }));
      onNotify?.(`Đã áp dụng Mẫu "${tpl.name}" cho ${targetIds.size} video.`);
    },
    [selectedBulkVideoIds, commitRoomMutation, combinedSourceVideos, onNotify]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#0B0C0E]">
      {/* Hidden File Inputs for Targeted Video Slot Uploads */}
      <input
        ref={slotMediaUploadRef}
        type="file"
        accept="video/quicktime,.mov,video/*,image/*"
        className="hidden"
        onChange={(e) => void handleSlotMediaFileSelected(e)}
      />
      <input
        ref={slotAudioUploadRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => void handleSlotAudioFileSelected(e)}
      />
      <input
        ref={slotLutUploadRef}
        type="file"
        accept=".cube"
        className="hidden"
        onChange={(e) => void handleSlotLutFileSelected(e)}
      />

      {/* Top Toolbar */}
      <BatchTopToolbar
        projectName={room.name}
        onChangeProjectName={(name) =>
          commitRoomMutation((prev) => ({ ...prev, name }))
        }
        videoCount={room.videos.length}
        readyCount={readyCount}
        errorCount={liveSnapshot.errorCount}
        warningCount={liveSnapshot.warningCount}
        status={room.status}
        workflowStage={room.workflowStage}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        canUndo={undoPast.length > 0}
        canRedo={undoFuture.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onBack={onBack}
        backLabel={backLabel}
        modeSlot={modeSlot}
        onPreviewActive={() => {
          const targetId = expandedVideoId || room.videos[0]?.id || null;
          if (targetId) setExpandedVideoId(targetId);
        }}
        onSaveProject={handleManualSave}
        onFinishToPlan={handleFinishClick}
        onOpenTemplateLibrary={() => {
          setTemplateLibraryTargetVideo(
            expandedVideoId
              ? room.videos.find((v) => v.id === expandedVideoId) ?? null
              : null
          );
          setShowTemplateLibraryModal(true);
        }}
        onToggleProCutDrawer={
          hideProCutDrawerButton ? undefined : () => setProCutDrawerOpen((v) => !v)
        }
        proCutDrawerOpen={proCutDrawerOpen}
        onOpenProfileVariants={onOpenProfileVariants}
        onAddBlankVideo={handleAddBlankVideo}
        hasApprovedSnapshot={Boolean(approvedSnapshot)}
        onNavigateStage={(stage: BatchWorkflowStage) => {
          if (stage === 'editing_room') {
            commitRoomMutation(
              (prev) => ({ ...prev, workflowStage: 'editing_room' }),
              false
            );
          } else if (stage === 'production_plan') {
            handleFinishClick();
          } else if (stage === 'render_export' && approvedSnapshot) {
            commitRoomMutation(
              (prev) => ({ ...prev, workflowStage: 'render_export' }),
              false
            );
          }
        }}
      />

      {/* Stage 1: Batch Editing Room + Collapsible Pro Cut Generator */}
      {room.workflowStage === 'editing_room' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <BatchVideoListPanel
            videos={room.videos}
            expandedVideoId={expandedVideoId}
            onToggleExpandVideo={(vidId) =>
              setExpandedVideoId((cur) => (cur === vidId ? null : vidId))
            }
            selectedBulkVideoIds={selectedBulkVideoIds}
            onToggleBulkSelectVideo={(vidId) =>
              setSelectedBulkVideoIds((prev) =>
                prev.includes(vidId)
                  ? prev.filter((id) => id !== vidId)
                  : [...prev, vidId]
              )
            }
            onSelectAllBulkVideos={(selectAll) =>
              setSelectedBulkVideoIds(
                selectAll ? room.videos.map((v) => v.id) : []
              )
            }
            onOpenBulkApplyTemplate={() => {
              setTemplateLibraryTargetVideo(null);
              setShowTemplateLibraryModal(true);
            }}
            onAddBlankVideo={handleAddBlankVideo}
            onDuplicateVideo={handleDuplicateVideo}
            onDeleteVideo={handleDeleteVideo}
            onChangeVideo={handleChangeVideo}
            onSaveAsTemplate={(vid) => setSaveTemplateTargetVideo(vid)}
            onOpenApplyTemplateForVideo={(vid) => {
              setTemplateLibraryTargetVideo(vid);
              setShowTemplateLibraryModal(true);
            }}
            mediaById={mediaById}
            sourceVideos={combinedSourceVideos}
            audioAssets={combinedAudioAssets}
            footageGroupMap={room.footageGroupMap}
            onSetFootageGroup={handleSetFootageGroup}
            introPool={introPool}
            outroPool={outroPool}
            musicPool={musicPool}
            overlayPool={overlayPool}
            lutPool={lutPool}
            allLuts={allAvailableLuts}
            sharedConfig={sharedConfig}
            brandLogos={brandLogos}
            titleTemplates={titleTemplates}
            onTriggerUploadForSlot={handleTriggerUploadForSlot}
            onOpenDriveForSlot={handleOpenDriveForSlot}
          />

          {/* Collapsible Pro Cut Batch Generator Side Drawer */}
          {proCutDrawerOpen && (
            <aside className="w-[380px] xl:w-[420px] shrink-0 bg-[#101218] border-l border-white/[0.1] flex flex-col min-h-0">
              <div className="p-3 border-b border-white/[0.08] space-y-2 shrink-0 bg-[#13161E]">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Tạo danh sách Batch từ Pro Cut</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setProCutDrawerOpen(false)}
                    className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={generatingFromProCut || batchPlan.length === 0}
                    onClick={() => void handleGenerateFromProCut('replace')}
                    className="flex-1 h-8 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 text-black text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    {generatingFromProCut ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Sinh {batchPlan.length} Video mới</span>
                  </button>

                  {room.videos.length > 0 && (
                    <button
                      type="button"
                      disabled={generatingFromProCut || batchPlan.length === 0}
                      onClick={() => void handleGenerateFromProCut('append')}
                      className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-zinc-100 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nối thêm</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onShuffleProCutPlan}
                    title="Xáo trộn phối hợp"
                    className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[#E4B872] flex items-center justify-center cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                </div>

                {!feasibility.feasible && feasibility.errors[0] && (
                  <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[10.5px]">
                    {feasibility.errors[0]}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3">{proCutPanelNode}</div>
            </aside>
          )}
        </div>
      )}

      {/* Stage 2: Production Plan Review */}
      {room.workflowStage === 'production_plan' && (
        <BatchProductionPlanView
          snapshot={liveSnapshot}
          onBackToEditingRoom={() =>
            commitRoomMutation(
              (prev) => ({
                ...prev,
                status: 'editing',
                workflowStage: 'editing_room',
              }),
              false
            )
          }
          onJumpToVideoInEditor={(videoId) => {
            setExpandedVideoId(videoId);
            commitRoomMutation(
              (prev) => ({
                ...prev,
                status: 'editing',
                workflowStage: 'editing_room',
              }),
              false
            );
          }}
          onConfirmAndStartRender={handleConfirmAndStartRender}
          onNotify={onNotify}
        />
      )}

      {/* Stage 3: Render & Export */}
      {room.workflowStage === 'render_export' && approvedSnapshot && (
        <BatchRenderExportView
          snapshot={approvedSnapshot}
          mediaById={mediaById}
          introPool={introPool}
          outroPool={outroPool}
          musicPool={musicPool}
          overlayPool={overlayPool}
          lutPool={lutPool}
          allLuts={allAvailableLuts}
          sharedConfig={sharedConfig}
          brandLogos={brandLogos}
          titleTemplates={titleTemplates}
          onBatchStatusChange={handleBatchStatusFromRender}
          onBackToPlan={() =>
            commitRoomMutation(
              (prev) => ({ ...prev, workflowStage: 'production_plan' }),
              false
            )
          }
          onBackToEditingRoom={() =>
            commitRoomMutation(
              (prev) => ({
                ...prev,
                status: 'editing',
                workflowStage: 'editing_room',
              }),
              false
            )
          }
          onNotify={onNotify}
        />
      )}

      {/* Save as Video Template Modal */}
      {saveTemplateTargetVideo && (
        <SaveVideoTemplateModal
          sourceVideo={saveTemplateTargetVideo}
          isAdmin={sessionInfo.isAdmin}
          createdBy={sessionInfo.username || 'user'}
          onClose={() => setSaveTemplateTargetVideo(null)}
          onSaved={(tpl) => {
            setVideoTemplates((prev) => [
              tpl,
              ...prev.filter((t) => t.id !== tpl.id),
            ]);
            onNotify?.(`Đã lưu Mẫu Video "${tpl.name}".`);
          }}
        />
      )}

      {/* Video Template Library & Apply Modal */}
      {showTemplateLibraryModal && (
        <VideoTemplateLibraryModal
          templates={videoTemplates}
          targetVideo={templateLibraryTargetVideo}
          bulkTargetCount={selectedBulkVideoIds.length}
          isAdmin={sessionInfo.isAdmin}
          createdBy={sessionInfo.username || 'user'}
          onApplyToTargetVideo={handleApplyTemplateToVideo}
          onApplyBulk={handleApplyTemplateBulk}
          onDeleteTemplate={async (id) => {
            await deleteBatchVideoTemplateFromDb(id, sessionInfo.isAdmin);
            setVideoTemplates((prev) => prev.filter((t) => t.id !== id));
          }}
          onDuplicatedTemplate={(tpl) => {
            setVideoTemplates((prev) => [tpl, ...prev]);
            onNotify?.(`Đã nhân bản thành mẫu cá nhân "${tpl.name}".`);
          }}
          onClose={() => setShowTemplateLibraryModal(false)}
        />
      )}

      {/* Finish Validation Summary Modal */}
      {finishModalSnapshot && (
        <FinishValidationModal
          snapshot={finishModalSnapshot}
          onJumpToVideo={(vidId) => {
            setExpandedVideoId(vidId);
            commitRoomMutation(
              (prev) => ({ ...prev, workflowStage: 'editing_room' }),
              false
            );
          }}
          onConfirmProceedToPlan={handleConfirmProceedToPlan}
          onClose={() => setFinishModalSnapshot(null)}
        />
      )}

      {/* Targeted Google Drive File Browser Modal for Individual Video Slots */}
      {driveModalTarget && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDriveModalTarget(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-[#13161E] border border-white/[0.12] p-4 space-y-3 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud className="w-4 h-4 text-[#E4B872] shrink-0" />
                <span className="font-semibold text-sm text-white truncate">
                  Chọn tệp từ Google Drive cho{' '}
                  {driveModalTarget.kind === 'footage_replace'
                    ? 'Cảnh quay (Footage)'
                    : driveModalTarget.kind === 'voice'
                    ? 'Giọng đọc (Voice)'
                    : driveModalTarget.kind === 'music'
                    ? 'Nhạc nền'
                    : driveModalTarget.kind === 'overlay'
                    ? 'Overlay'
                    : driveModalTarget.kind === 'lut'
                    ? 'Bảng màu LUT (.cube)'
                    : driveModalTarget.kind.toUpperCase()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDriveModalTarget(null)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!driveServerReady && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
                Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng. Bạn vẫn có thể dán link thư mục công khai nếu đã cấu hình API key.
              </div>
            )}

            {driveError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-[11px]">
                {driveError}
              </div>
            )}

            <div className="flex items-center gap-1.5 shrink-0">
              <input
                type="text"
                value={driveUrlDraft}
                onChange={(e) => setDriveUrlDraft(e.target.value)}
                placeholder="Dán link / ID thư mục Google Drive công khai..."
                className="flex-1 h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
              />
              <button
                type="button"
                disabled={!driveUrlDraft.trim() || driveLoading}
                onClick={async () => {
                  setDriveLoading(true);
                  setDriveError(null);
                  try {
                    const folder = await resolvePublicDriveFolder(driveUrlDraft);
                    setDriveSelectedFolder(folder);
                    await fetchDriveFoldersAndFiles(
                      folder.id,
                      driveModalTarget.kind
                    );
                  } catch (err) {
                    setDriveError(
                      err instanceof Error
                        ? err.message
                        : 'Không thể mở thư mục Google Drive.'
                    );
                  } finally {
                    setDriveLoading(false);
                  }
                }}
                className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 text-black font-semibold text-xs cursor-pointer"
              >
                Mở thư mục
              </button>
            </div>

            {defaultDriveRootId && (
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const pid =
                          driveSelectedFolder?.id ||
                          driveFolderStack[driveFolderStack.length - 1]?.id ||
                          defaultDriveRootId;
                        void fetchDriveFoldersAndFiles(
                          pid,
                          driveModalTarget.kind,
                          driveSearch.trim() || undefined
                        );
                      }
                    }}
                    placeholder="Tìm thư mục hoặc tệp..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const pid =
                      driveSelectedFolder?.id ||
                      driveFolderStack[driveFolderStack.length - 1]?.id ||
                      defaultDriveRootId;
                    void fetchDriveFoldersAndFiles(
                      pid,
                      driveModalTarget.kind,
                      driveSearch.trim() || undefined
                    );
                  }}
                  className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer"
                >
                  Tìm
                </button>
              </div>
            )}

            {driveFolderStack.length > 0 && defaultDriveRootId && (
              <div className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-400 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDriveFolderStack([]);
                    setDriveSelectedFolder(null);
                    void fetchDriveFoldersAndFiles(
                      defaultDriveRootId,
                      driveModalTarget.kind
                    );
                  }}
                  className="text-[#E4B872] hover:underline cursor-pointer"
                >
                  Thư mục gốc
                </button>
                {driveFolderStack.map((bc, idx) => (
                  <React.Fragment key={bc.id}>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = driveFolderStack.slice(0, idx + 1);
                        setDriveFolderStack(next);
                        setDriveSelectedFolder({ id: bc.id, name: bc.name });
                        void fetchDriveFoldersAndFiles(bc.id, driveModalTarget.kind);
                      }}
                      className="text-zinc-200 hover:text-[#E4B872] cursor-pointer"
                    >
                      {bc.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {driveLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
                  <span>Đang đọc nội dung Google Drive...</span>
                </div>
              ) : (
                <>
                  {driveFolders.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] uppercase tracking-wide text-zinc-400">
                        Thư mục con ({driveFolders.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {driveFolders.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setDriveFolderStack((prev) => [
                                ...prev,
                                { id: f.id, name: f.name },
                              ]);
                              setDriveSelectedFolder(f);
                              void fetchDriveFoldersAndFiles(
                                f.id,
                                driveModalTarget.kind
                              );
                            }}
                            className="p-2 rounded-lg bg-[#0B0C0E] hover:border-[#D4A359]/50 border border-white/[0.08] flex items-center gap-2 text-left cursor-pointer"
                          >
                            <FolderOpen className="w-4 h-4 text-[#E4B872] shrink-0" />
                            <span className="truncate text-zinc-100">{f.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {driveFiles.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-[10.5px] uppercase tracking-wide text-zinc-400">
                        Tệp media ({driveFiles.length})
                      </div>
                      <div className="space-y-1">
                        {driveFiles.map((file) => (
                          <div
                            key={file.id}
                            className="p-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-zinc-100 font-medium truncate">
                                {file.name}
                              </div>
                              <div className="text-[10px] text-zinc-400">
                                {file.size
                                  ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
                                  : 'Google Drive'}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={driveDownloadingFileId !== null}
                              onClick={() => void handlePickDriveFile(file)}
                              className="h-7 px-3 rounded-md bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 text-black font-semibold text-[11px] shrink-0 cursor-pointer"
                            >
                              {driveDownloadingFileId === file.id
                                ? 'Đang tải...'
                                : 'Chọn tệp này'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    driveFolders.length === 0 && (
                      <div className="py-8 text-center text-zinc-400 text-xs">
                        Không có tệp phù hợp trong thư mục này. Hãy mở thư mục con hoặc dán link thư mục Drive công khai ở trên.
                      </div>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
