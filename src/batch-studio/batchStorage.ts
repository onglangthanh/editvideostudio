import {
  STORE_BATCH_PLAN_SNAPSHOTS,
  STORE_BATCH_ROOMS,
  STORE_BATCH_VIDEO_TEMPLATES,
  openDatabase,
} from '../project-manager/indexedDbStorage';
import {
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  BatchPlanItem,
  BatchRhythmConfig,
} from '../music-sync/batchRhythmEngine';
import { generateRhythmSequence } from '../music-sync/syncPlanner';
import type { MusicSyncConfig, SourceVideoAnalysis } from '../music-sync/types';
import type { MediaAsset } from '../types/studio';
import { generateId, roundTime } from '../utils/timecode';
import type {
  BatchOverlayLayerItem,
  BatchProjectRoom,
  BatchSceneClip,
  BatchVideoItem,
  BatchVideoTemplate,
  FootageGroupTag,
  ProductionPlanSnapshot,
} from './types';

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ---------- Batch Project Room Persistence ----------

export async function saveBatchProjectRoomToDb(room: BatchProjectRoom): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_ROOMS)) return;
  const tx = db.transaction(STORE_BATCH_ROOMS, 'readwrite');
  const payload: BatchProjectRoom = {
    ...room,
    updatedAt: Date.now(),
  };
  await idbReq(tx.objectStore(STORE_BATCH_ROOMS).put(payload));
}

export async function loadBatchProjectRoomFromDb(
  id: string
): Promise<BatchProjectRoom | null> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_ROOMS)) return null;
  const tx = db.transaction(STORE_BATCH_ROOMS, 'readonly');
  const rec = await idbReq<BatchProjectRoom | undefined>(
    tx.objectStore(STORE_BATCH_ROOMS).get(id)
  );
  return rec ?? null;
}

export async function listBatchProjectRoomsFromDb(): Promise<BatchProjectRoom[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_ROOMS)) return [];
  const tx = db.transaction(STORE_BATCH_ROOMS, 'readonly');
  const rows = await idbReq<BatchProjectRoom[]>(
    tx.objectStore(STORE_BATCH_ROOMS).getAll()
  );
  return rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function deleteBatchProjectRoomFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_ROOMS)) return;
  const tx = db.transaction(STORE_BATCH_ROOMS, 'readwrite');
  await idbReq(tx.objectStore(STORE_BATCH_ROOMS).delete(id));
}

// ---------- Production Plan Snapshot Persistence ----------

export async function saveProductionPlanSnapshotToDb(
  snapshot: ProductionPlanSnapshot
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_PLAN_SNAPSHOTS)) return;
  const tx = db.transaction(STORE_BATCH_PLAN_SNAPSHOTS, 'readwrite');
  await idbReq(tx.objectStore(STORE_BATCH_PLAN_SNAPSHOTS).put(snapshot));
}

export async function loadProductionPlanSnapshotFromDb(
  snapshotId: string
): Promise<ProductionPlanSnapshot | null> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_PLAN_SNAPSHOTS)) return null;
  const tx = db.transaction(STORE_BATCH_PLAN_SNAPSHOTS, 'readonly');
  const rec = await idbReq<ProductionPlanSnapshot | undefined>(
    tx.objectStore(STORE_BATCH_PLAN_SNAPSHOTS).get(snapshotId)
  );
  return rec ?? null;
}

// ---------- Batch Video Templates Persistence (Fixed & Flexible) ----------

const batchTemplateListeners = new Set<() => void>();

export function subscribeBatchVideoTemplatesChange(
  listener: () => void
): () => void {
  batchTemplateListeners.add(listener);
  return () => {
    batchTemplateListeners.delete(listener);
  };
}

function notifyBatchVideoTemplatesChange(): void {
  for (const listener of batchTemplateListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export async function listBatchVideoTemplatesFromDb(): Promise<BatchVideoTemplate[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_VIDEO_TEMPLATES)) return [];
  const tx = db.transaction(STORE_BATCH_VIDEO_TEMPLATES, 'readonly');
  const rows = await idbReq<BatchVideoTemplate[]>(
    tx.objectStore(STORE_BATCH_VIDEO_TEMPLATES).getAll()
  );
  return rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function saveBatchVideoTemplateToDb(
  template: BatchVideoTemplate,
  isAdmin = false
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_VIDEO_TEMPLATES)) return;
  const existing = await idbReq<BatchVideoTemplate | undefined>(
    db
      .transaction(STORE_BATCH_VIDEO_TEMPLATES, 'readonly')
      .objectStore(STORE_BATCH_VIDEO_TEMPLATES)
      .get(template.id)
  );
  if (existing && existing.ownership === 'admin' && !isAdmin) {
    throw new Error('Không thể ghi đè Mẫu Admin. Hãy dùng "Nhân bản thành mẫu cá nhân".');
  }
  const tx = db.transaction(STORE_BATCH_VIDEO_TEMPLATES, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_BATCH_VIDEO_TEMPLATES).put({
      ...template,
      updatedAt: Date.now(),
    })
  );
  notifyBatchVideoTemplatesChange();
}

export async function duplicateBatchVideoTemplateAsPersonal(
  source: BatchVideoTemplate,
  createdBy: string,
  newName?: string
): Promise<BatchVideoTemplate> {
  const now = Date.now();
  const cloned = JSON.parse(JSON.stringify(source)) as BatchVideoTemplate;
  const personal: BatchVideoTemplate = {
    ...cloned,
    id: generateId('bvt'),
    name: newName?.trim() || `${source.name} (Bản sao)`,
    ownership: 'personal',
    createdBy,
    createdAt: now,
    updatedAt: now,
  };
  await saveBatchVideoTemplateToDb(personal, true);
  return personal;
}

export async function deleteBatchVideoTemplateFromDb(
  id: string,
  isAdmin = false
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_VIDEO_TEMPLATES)) return;
  const existing = await idbReq<BatchVideoTemplate | undefined>(
    db
      .transaction(STORE_BATCH_VIDEO_TEMPLATES, 'readonly')
      .objectStore(STORE_BATCH_VIDEO_TEMPLATES)
      .get(id)
  );
  if (!existing) return;
  if (existing.ownership === 'admin' && !isAdmin) {
    throw new Error('Không có quyền xóa Mẫu Admin dùng chung.');
  }
  const tx = db.transaction(STORE_BATCH_VIDEO_TEMPLATES, 'readwrite');
  await idbReq(tx.objectStore(STORE_BATCH_VIDEO_TEMPLATES).delete(id));
  notifyBatchVideoTemplatesChange();
}

// ---------- Directory / Output Saving Helpers (File System Access API + Fallback) ----------

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
}

export type DirectoryPickerUnavailableReason =
  | 'no_api'
  | 'insecure_context'
  | 'cross_origin_iframe';

export interface DirectoryPickerSupportStatus {
  supported: boolean;
  reason?: DirectoryPickerUnavailableReason;
  message?: string;
}

export interface PickDirectoryResult {
  handle: FileSystemDirectoryHandle | null;
  error?: string;
  fallbackToDirectMode?: boolean;
  unavailableReason?: DirectoryPickerUnavailableReason;
}

export function isCrossOriginSubframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self === window.top) return false;
    const ancestorOrigins = window.location?.ancestorOrigins;
    if (ancestorOrigins && ancestorOrigins.length > 0) {
      for (let i = 0; i < ancestorOrigins.length; i++) {
        if (ancestorOrigins[i] !== window.location.origin) {
          return true;
        }
      }
    }
    const topOrigin = window.top?.location?.origin;
    return !topOrigin || topOrigin !== window.location.origin;
  } catch {
    return true;
  }
}

export function getDirectoryPickerSupport(): DirectoryPickerSupportStatus {
  if (
    typeof window === 'undefined' ||
    typeof (window as DirectoryPickerWindow).showDirectoryPicker !== 'function'
  ) {
    return {
      supported: false,
      reason: 'no_api',
      message:
        'Trình duyệt hiện tại không hỗ trợ chọn thư mục trực tiếp (chỉ khả dụng trên Chrome/Edge desktop). Hệ thống tự động lưu tạm để tải từng file hoặc đóng gói ZIP.',
    };
  }

  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'insecure_context',
      message:
        'Kết nối hiện tại không phải ngữ cảnh bảo mật (HTTPS) nên trình duyệt không cho phép chọn thư mục. Đã chuyển sang chế độ tải xuống trực tiếp / đóng gói ZIP.',
    };
  }

  if (isCrossOriginSubframe()) {
    return {
      supported: false,
      reason: 'cross_origin_iframe',
      message:
        'Ứng dụng đang chạy trong khung nhúng (iframe) nên trình duyệt chặn mở bộ chọn thư mục cục bộ. Đã chuyển sang chế độ lưu tạm để tải trực tiếp từng file .mp4 hoặc đóng gói ZIP.',
    };
  }

  return { supported: true };
}

export function supportsDirectoryPicker(): boolean {
  return getDirectoryPickerSupport().supported;
}

export async function pickRenderOutputDirectory(): Promise<PickDirectoryResult> {
  const support = getDirectoryPickerSupport();
  if (!support.supported) {
    return {
      handle: null,
      error: support.message,
      fallbackToDirectMode: true,
      unavailableReason: support.reason,
    };
  }

  try {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker!;
    const handle = await picker({
      id: 'thienlinh_batch_output',
      mode: 'readwrite',
      startIn: 'videos',
    });
    return { handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null };
    }
    const rawMsg = err instanceof Error ? err.message : '';
    const isSecurityOrCrossOrigin =
      (err instanceof DOMException && err.name === 'SecurityError') ||
      /cross[- ]?origin|sub[- ]?frame|file picker|not allowed/i.test(rawMsg);

    if (isSecurityOrCrossOrigin) {
      return {
        handle: null,
        fallbackToDirectMode: true,
        unavailableReason: 'cross_origin_iframe',
        error:
          'Môi trường khung nhúng hiện tại không cho phép mở bộ chọn thư mục. Đã chuyển sang chế độ lưu / tải xuống trực tiếp hoặc đóng gói ZIP.',
      };
    }

    return {
      handle: null,
      fallbackToDirectMode: true,
      error:
        'Không thể mở bộ chọn thư mục trong môi trường này. Đã chuyển sang chế độ lưu / tải xuống trực tiếp hoặc đóng gói ZIP.',
    };
  }
}

export function sanitizeOutputBasename(rawName: string, fallback = 'Video_001'): string {
  const cleaned = (rawName || '')
    .trim()
    .replace(/\.mp4$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export async function writeBlobToDirectoryWithCollisionSafeName(
  dirHandle: FileSystemDirectoryHandle,
  desiredFilename: string,
  blob: Blob
): Promise<string> {
  const baseWithExt = desiredFilename.toLowerCase().endsWith('.mp4')
    ? desiredFilename
    : `${desiredFilename}.mp4`;
  const stem = baseWithExt.slice(0, -4);
  let candidate = baseWithExt;
  let counter = 1;

  // Check if file already exists in target folder to avoid silent overwrite
  while (counter <= 200) {
    try {
      await dirHandle.getFileHandle(candidate, { create: false });
      candidate = `${stem}_${counter}.mp4`;
      counter += 1;
    } catch {
      break;
    }
  }

  const fileHandle = await dirHandle.getFileHandle(candidate, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return candidate;
}

// ---------- Migration & Plan Conversion Helpers ----------

function deterministicHash(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export function convertLegacyPlanItemToBatchVideoItem(params: {
  item: BatchPlanItem;
  config: BatchRhythmConfig;
  sourceVideos: MediaAsset[];
  videoAnalyses: Record<string, SourceVideoAnalysis>;
  footageGroupMap: Record<string, FootageGroupTag>;
  overlayPool: BatchOverlayOption[];
  musicPool: BatchMusicOption[];
  lutPool: BatchLutOption[];
  fpsFallback?: number;
}): BatchVideoItem {
  const {
    item,
    sourceVideos,
    videoAnalyses,
    footageGroupMap,
    overlayPool,
    fpsFallback = 30,
  } = params;

  const cfg = item.configOverride ?? params.config;
  const aspectRatio = item.aspectRatio ?? cfg.aspectRatio;
  const fps = Math.max(
    24,
    Math.min(
      60,
      Math.round(item.fpsOverride ?? fpsFallback)
    )
  );
  const videoMap = new Map(sourceVideos.map((v) => [v.id, v]));
  const muteOriginal = item.muteOriginalAudioResolved ?? cfg.muteOriginalAudio;

  // Build real independent scenes using generateRhythmSequence when analyses exist, else clean round-robin
  const validSourceIds = cfg.selectedSourceIds.filter((id) => {
    const va = videoAnalyses[id];
    const asset = videoMap.get(id);
    return Boolean(asset) && Boolean(!va || va.canDecode);
  });

  const orderedIds = [...validSourceIds].sort(
    (a, b) =>
      (deterministicHash(item.seedVariant + a.length * 13) % 997) -
      (deterministicHash(item.seedVariant + b.length * 13) % 997)
  );

  const scenes: BatchSceneClip[] = [];
  let generatedScenes = false;

  const allHaveDecodedAnalysis =
    orderedIds.length > 0 &&
    orderedIds.every((id) => Boolean(videoAnalyses[id]?.canDecode));

  if (allHaveDecodedAnalysis) {
    try {
      const syncConfig: MusicSyncConfig = {
        pacingMode: 'rhythm_sequence',
        musicAssetId: null,
        selectedSourceIds: orderedIds,
        aspectRatio,
        editingStyle: 'dynamic',
        selectionMode: 'auto',
        sceneCount: item.profile.sceneCount,
        smartOrder: cfg.smartOrder,
        adaptiveBeatDistribution: true,
        strongBeatPriority: true,
        hardCut: true,
        muteOriginalAudio: muteOriginal,
        shotDurationMode: 'auto',
        minShotDuration: item.profile.minCut,
        maxShotDuration: item.profile.maxCut,
        rhythmTotalDuration: item.profile.totalDuration,
        rhythmSequenceInput: item.profile.profile.pattern,
      };
      const seq = generateRhythmSequence(syncConfig, sourceVideos, videoAnalyses, fps, {
        previewVersion: item.index,
        seedVariant: item.seedVariant,
        optionalMusicAsset: null,
      });
      for (let i = 0; i < seq.scenes.length; i++) {
        const sc = seq.scenes[i];
        const asset = videoMap.get(sc.sourceAssetId);
        const srcTotal = Math.max(0.4, asset?.duration || sc.sourceOut || sc.duration);
        const slotDur = roundTime(Math.max(0.25, sc.timelineOut - sc.timelineIn));
        const cutTrans =
          i > 0 ? item.resolvedTransitions?.find((c) => c.cutIndex === i) : undefined;
        scenes.push({
          sceneId: generateId('sc'),
          order: i + 1,
          sourceAssetId: sc.sourceAssetId,
          sourceName: asset?.name || `Cảnh ${i + 1}`,
          sourceType: asset?.type === 'image' ? 'image' : 'video',
          sourceOrigin: 'project',
          footageGroup: footageGroupMap[sc.sourceAssetId] ?? 'untagged',
          sourceTotalDuration: srcTotal,
          inPoint: roundTime(sc.sourceIn),
          outPoint: roundTime(Math.min(srcTotal, sc.sourceOut)),
          duration: slotDur,
          speed: sc.speed ?? 1,
          loop: Boolean(sc.loop) || slotDur > Math.max(0.2, sc.sourceOut - sc.sourceIn) + 0.05,
          muteOriginalAudio: muteOriginal,
          volume: muteOriginal ? 0 : 1,
          fit: 'cover',
          transitionIn: cutTrans ? cutTrans.clipTransitionType : 'none',
          transitionDuration: cutTrans ? cutTrans.durationSec : 0,
        });
      }
      generatedScenes = scenes.length > 0;
    } catch {
      generatedScenes = false;
    }
  }

  if (!generatedScenes) {
    const durations =
      item.profile.parsed.effectiveDurations.length > 0
        ? item.profile.parsed.effectiveDurations
        : [Math.max(2, item.bodyDuration || 4)];
    const fallbackPool =
      orderedIds.length > 0
        ? orderedIds.map((id) => videoMap.get(id)).filter((v): v is MediaAsset => Boolean(v))
        : sourceVideos;
    for (let i = 0; i < durations.length; i++) {
      const slotDur = roundTime(Math.max(0.25, durations[i]));
      const asset =
        fallbackPool.length > 0
          ? fallbackPool[(i + item.index - 1) % fallbackPool.length]
          : undefined;
      const srcTotal = Math.max(0.4, asset?.duration || slotDur);
      const maxStart = Math.max(0, srcTotal - slotDur);
      const headPad = maxStart > 0.45 ? 0.15 : maxStart > 0.2 ? 0.08 : 0;
      const tailPad = maxStart > 0.45 ? 0.12 : 0;
      const safeSpan = Math.max(0, maxStart - headPad - tailPad);
      const inPt =
        maxStart > 0.15
          ? roundTime(
              headPad + (((i + 1) * 0.37 + ((item.index % 5) + 1) * 0.19) % 1) * safeSpan
            )
          : 0;
      const outPt = roundTime(Math.min(srcTotal, inPt + slotDur));
      const cutTrans =
        i > 0 ? item.resolvedTransitions?.find((c) => c.cutIndex === i) : undefined;
      scenes.push({
        sceneId: generateId('sc'),
        order: i + 1,
        sourceAssetId: asset?.id || '',
        sourceName: asset?.name || `Chưa có cảnh ${i + 1}`,
        sourceType: asset?.type === 'image' ? 'image' : 'video',
        sourceOrigin: 'project',
        footageGroup: asset ? footageGroupMap[asset.id] ?? 'untagged' : 'untagged',
        sourceTotalDuration: srcTotal,
        inPoint: inPt,
        outPoint: Math.max(roundTime(inPt + 0.25), outPt),
        duration: slotDur,
        speed: 1,
        loop: Boolean(asset && slotDur > srcTotal + 0.05),
        muteOriginalAudio: muteOriginal,
        volume: muteOriginal ? 0 : 1,
        fit: 'cover',
        transitionIn: cutTrans ? cutTrans.clipTransitionType : 'none',
        transitionDuration: cutTrans ? cutTrans.durationSec : 0,
        shortFootageWarning:
          asset && asset.type === 'video' && srcTotal < slotDur - 0.08
            ? `Footage (${srcTotal.toFixed(1)}s) ngắn hơn thời lượng cảnh (${slotDur.toFixed(1)}s)`
            : undefined,
      });
    }
  }

  const thumbUrl = scenes
    .map((s) => videoMap.get(s.sourceAssetId)?.thumbnailUrl)
    .find(Boolean);

  const introMeta = item.introResolvedMeta;
  const introEnabled = Boolean(introMeta?.enabled ?? (item.introOption && item.introDuration > 0));
  const introConfig: BatchVideoItem['intro'] = {
    enabled: introEnabled,
    mode: !introEnabled
      ? 'none'
      : introMeta && introMeta.sourceMode !== 'media'
      ? 'creative'
      : item.introOption?.sourceType === 'drive_media'
      ? 'drive'
      : 'library',
    choiceId: item.introOption?.choiceId || introMeta?.choiceId || '',
    label: introMeta?.label || item.introOption?.label || 'Không dùng Intro',
    durationSec: introEnabled ? roundTime(Math.max(0.5, item.introDuration || 3.5)) : 0,
    sourceMode: introMeta?.sourceMode || 'media',
    titleTemplateId: introMeta?.titleTemplateId,
    motionTitleId: introMeta?.motionTitleId,
    headlineText: introMeta?.headlineText,
    kickerText: introMeta?.kickerText,
    subText: introMeta?.subText,
    showLogo: introMeta?.showLogo,
    transitionType: introMeta?.transitionType,
    driveFolderId: cfg.introDriveFolderId,
    driveFolderName: introMeta?.driveFolderName ?? cfg.introDriveFolderName,
  };

  const outroMeta = item.outroResolvedMeta;
  const outroEnabled = Boolean(outroMeta?.enabled ?? (item.outroOption && item.outroDuration > 0));
  const isRandomOutro =
    outroEnabled && (outroMeta?.pickMode === 'auto_no_repeat' || cfg.outroMode === 'auto_no_repeat');
  const outroConfig: BatchVideoItem['outro'] = {
    enabled: outroEnabled,
    mode: !outroEnabled ? 'none' : isRandomOutro ? 'locked_random' : 'manual',
    choiceId: item.outroOption?.choiceId || outroMeta?.choiceId || '',
    label: outroMeta?.label || item.outroOption?.label || 'Không dùng Outro',
    durationSec: outroEnabled ? roundTime(Math.max(0.5, item.outroDuration || 4.0)) : 0,
    sourceScope: (outroMeta?.sourceScope ?? cfg.outroSourceScope) === 'drive_folder' ? 'drive_folder' : 'library',
    driveFolderId: cfg.outroDriveFolderId,
    driveFolderName: outroMeta?.driveFolderName ?? cfg.outroDriveFolderName,
    headlineText: outroMeta?.headlineText,
    ctaText: outroMeta?.ctaText,
    showLogo: outroMeta?.showLogo,
    lockedRandomSeed: isRandomOutro ? item.seedVariant : undefined,
    lockedAt: isRandomOutro ? Date.now() : undefined,
  };

  const titleMeta = item.titleResolvedMeta;
  const rawTitleTplId = item.titleTemplateId || '';
  const isMotionPrefixed = rawTitleTplId.startsWith('tpl_motion:');
  const cleanTitleTplId = isMotionPrefixed
    ? rawTitleTplId.slice('tpl_motion:'.length)
    : rawTitleTplId.startsWith('tpl_title:')
    ? rawTitleTplId.slice('tpl_title:'.length)
    : rawTitleTplId;
  const resolvedTitleKind: BatchVideoItem['title']['libraryKind'] = isMotionPrefixed
    ? titleMeta?.templateName?.toLowerCase().includes('motion studio')
      ? 'motion_studio'
      : 'motion_title'
    : 'title';

  const titleConfig: BatchVideoItem['title'] = {
    enabled: item.titleEnabledResolved,
    libraryKind: resolvedTitleKind,
    templateId: cleanTitleTplId,
    templateName: item.titleTemplateName || 'Title',
    line1: item.titleLine1 || '',
    line2: item.titleLine2 || '',
    startMode: item.titleStartMode,
    offsetSec: item.titleOffsetSec,
    startTime: roundTime(item.titleStartTime ?? introConfig.durationSec),
    durationSec: roundTime(Math.max(0.5, item.titleDuration || 4.0)),
    x: item.titleX ?? 50,
    y: item.titleY ?? 80,
    scale: item.titleScale ?? 100,
    maxWidthPercent: titleMeta?.maxWidthPercent ?? cfg.titleMaxWidthPercent ?? 76,
    animationPreset: titleMeta?.animationPreset ?? cfg.titleAnimationPreset ?? 'slide_up',
  };

  // Convert multi-MOV or single overlay into independent BatchOverlayLayerItem[]
  const overlays: BatchOverlayLayerItem[] = [];
  if (item.overlayEnabledResolved) {
    if (item.resolvedMovItems && item.resolvedMovItems.length > 0) {
      for (const inst of item.resolvedMovItems) {
        const matchedOpt =
          overlayPool.find((o) => o.choiceId === inst.choiceId) ??
          (item.overlayOption?.choiceId === inst.choiceId ? item.overlayOption : undefined);
        overlays.push({
          id: generateId('ovl'),
          choiceId: inst.choiceId,
          label: inst.label,
          sourceType: inst.choiceId.startsWith('tpl_')
            ? 'template'
            : matchedOpt?.sourceType ?? 'project_media',
          mediaId: matchedOpt?.mediaAsset.id,
          startTime: roundTime(inst.startTime),
          durationSec: roundTime(Math.max(0.3, inst.duration)),
          x: inst.x,
          y: inst.y,
          scale: inst.scale,
          opacity: inst.opacity,
          blendMode: inst.blendMode,
          rotation: inst.rotation,
          fadeInSec: inst.fadeInSec ?? 0.2,
          fadeOutSec: inst.fadeOutSec ?? 0.2,
          endHandling: inst.endHandling === 'stop_before_outro' ? 'stop_before_outro' : 'duration',
          enabled: true,
        });
      }
    } else if (item.overlayOption) {
      overlays.push({
        id: generateId('ovl'),
        choiceId: item.overlayOption.choiceId,
        label: item.overlayOption.label,
        sourceType: item.overlayOption.sourceType,
        mediaId: item.overlayOption.mediaAsset.id,
        startTime: roundTime(item.overlayStartTime ?? introConfig.durationSec),
        durationSec: roundTime(Math.max(0.4, item.overlayDuration || item.bodyDuration)),
        x: item.overlayX,
        y: item.overlayY,
        scale: item.overlayScale,
        opacity: item.overlayOpacity,
        blendMode: item.overlayBlendMode,
        rotation: item.overlayRotation,
        fadeInSec: cfg.overlayFadeIn ?? 0.25,
        fadeOutSec: cfg.overlayFadeOut ?? 0.25,
        endHandling: item.overlayEndMode === 'before_outro' ? 'stop_before_outro' : 'duration',
        enabled: true,
      });
    }
  }

  const musicDur = Math.max(
    0.5,
    item.musicOption?.mediaAsset.duration || item.totalDuration || 20
  );
  const musicStart = roundTime(Math.max(0, item.musicTimelineStart));
  const musicEnd = roundTime(
    Math.max(musicStart + 0.5, item.musicTimelineEnd || item.totalDuration)
  );
  const musicConfig: BatchVideoItem['music'] = {
    enabled: Boolean(item.musicOption),
    choiceId: item.musicOption?.choiceId || '',
    label: item.musicOption?.label || 'Không dùng nhạc nền',
    sourceOrigin:
      item.musicOption?.sourceType === 'drive_media'
        ? 'drive'
        : item.musicOption?.sourceType === 'brand_asset'
        ? 'brand'
        : 'project',
    mediaId: item.musicOption?.mediaAsset.id,
    assetDurationSec: musicDur,
    timelineMode: item.musicTimelineMode,
    startTime: musicStart,
    endTime: musicEnd,
    inPoint: 0,
    outPoint: roundTime(Math.min(musicDur, musicEnd - musicStart)),
    volume: item.musicVolumeResolved ?? cfg.musicVolume ?? 0.85,
    fadeInSec: cfg.musicFadeInSec ?? 0.35,
    fadeOutSec: cfg.musicFadeOutSec ?? 0.6,
    shortPolicy: 'loop',
    autoSmartTrim: cfg.autoSmartTrimMusic,
    muted: false,
  };

  const voiceConfig: BatchVideoItem['voice'] = {
    enabled: false,
    sourceOrigin: 'none',
    assetDurationSec: 0,
    startTime: introConfig.durationSec,
    inPoint: 0,
    outPoint: 0,
    volume: 1,
    muted: false,
    fadeInSec: 0.15,
    fadeOutSec: 0.2,
    loop: false,
  };

  const lutConfig: BatchVideoItem['lut'] = {
    enabled: item.lutEnabledResolved && Boolean(item.lutOption),
    choiceId: item.lutOption?.choiceId || '',
    label: item.lutOption?.label || 'Không dùng LUT',
    sourceType: item.lutOption?.sourceType || 'builtin',
    lutId: item.lutOption?.lut.id || '',
    intensity: item.lutIntensity ?? 0.75,
    applyScope: item.lutApplyScope ?? 'body_only',
    startTime: roundTime(item.lutStartTime ?? 0),
    endMode: cfg.lutEndMode ?? 'to_end',
    endTime: roundTime(item.lutEndTime ?? item.totalDuration),
    adjustments: { ...(cfg.lutAdjustments || { exposure: 0, contrast: 0, saturation: 0, temperature: 0 }) },
    duotone: item.colorDuotone ? { ...item.colorDuotone } : undefined,
  };

  const code = `Video ${String(item.index).padStart(3, '0')}`;
  const fallbackName = `Video_${String(item.index).padStart(3, '0')}`;

  return {
    id: item.itemId || generateId(`batch_vid_${item.index}`),
    index: item.index,
    code,
    name: item.outputName || fallbackName,
    aspectRatio,
    exportResolution: item.exportResolution || cfg.exportResolution || '1080p',
    fps,
    profileId: item.profile.profile.id,
    profileName: item.profile.profile.name,
    profilePattern: item.profile.profile.pattern,
    seedVariant: item.seedVariant,
    muteOriginalAudio: muteOriginal,
    editStatus: 'unedited',
    resourceStatus: scenes.some((s) => !s.sourceAssetId)
      ? 'missing'
      : scenes.some((s) => Boolean(s.shortFootageWarning))
      ? 'warning'
      : 'ok',
    isCompletedMarked: false,
    thumbnailUrl: thumbUrl,
    scenes,
    intro: introConfig,
    outro: outroConfig,
    title: titleConfig,
    overlays,
    voice: voiceConfig,
    music: musicConfig,
    lut: lutConfig,
    endingTransition: item.endingTransitionResolved ?? 'none',
    endingDurationSec: item.endingDurationResolved ?? 0.5,
    extraCustomClips: [],
    updatedAt: Date.now(),
  };
}

export function applyBatchVideoTemplateToVideo(params: {
  template: BatchVideoTemplate;
  targetVideo: BatchVideoItem;
  sourceVideos: MediaAsset[];
  footageGroupMap: Record<string, FootageGroupTag>;
}): BatchVideoItem {
  const { template, targetVideo, sourceVideos, footageGroupMap } = params;
  const mediaById = new Map(sourceVideos.map((v) => [v.id, v]));

  let nextScenes: BatchSceneClip[] = [];

  if (
    template.templateMode === 'fixed' &&
    template.fixedSceneRefs &&
    template.fixedSceneRefs.length > 0
  ) {
    nextScenes = template.fixedSceneRefs.map((ref, idx) => {
      const asset = ref.sourceAssetId ? mediaById.get(ref.sourceAssetId) : undefined;
      const srcTotal = Math.max(0.4, asset?.duration || ref.duration || 1);
      return {
        sceneId: generateId('sc'),
        order: idx + 1,
        sourceAssetId: asset ? asset.id : ref.sourceAssetId,
        sourceName: ref.sourceName,
        sourceType: asset?.type === 'image' ? 'image' : 'video',
        sourceOrigin: ref.sourceOrigin,
        footageGroup: ref.footageGroup,
        sourceTotalDuration: srcTotal,
        inPoint: ref.inPoint,
        outPoint: ref.outPoint,
        duration: ref.duration,
        speed: ref.speed,
        loop: ref.loop,
        muteOriginalAudio: template.muteOriginalAudio,
        volume: template.muteOriginalAudio ? 0 : 1,
        fit: 'cover',
        transitionIn: ref.transitionIn,
        transitionDuration: ref.transitionDuration,
        shortFootageWarning: !asset
          ? `Không tìm thấy file nguồn "${ref.sourceName}" từ mẫu cố định.`
          : undefined,
      };
    });
  } else {
    // Flexible mode: preserve existing video footage (or pick from sourceVideos), adapt to template slot durations
    const slotDurations =
      template.sceneSlotDurations.length > 0
        ? template.sceneSlotDurations
        : targetVideo.scenes.map((s) => s.duration);
    const existingPool = targetVideo.scenes.filter((s) => s.sourceAssetId);

    nextScenes = slotDurations.map((rawDur, idx) => {
      const slotDur = roundTime(Math.max(0.25, rawDur));
      const existingScene = existingPool[idx];
      const fallbackAsset =
        sourceVideos.length > 0
          ? sourceVideos[(idx + targetVideo.index - 1) % sourceVideos.length]
          : undefined;
      const asset = existingScene
        ? mediaById.get(existingScene.sourceAssetId) ?? fallbackAsset
        : fallbackAsset;
      const srcTotal = Math.max(0.4, asset?.duration || existingScene?.sourceTotalDuration || slotDur);
      const inPt = existingScene ? Math.min(existingScene.inPoint, Math.max(0, srcTotal - 0.3)) : 0;
      const outPt = roundTime(Math.min(srcTotal, inPt + slotDur));
      const needsLoop = Boolean(asset && asset.type === 'video' && srcTotal < slotDur - 0.08);

      return {
        sceneId: generateId('sc'),
        order: idx + 1,
        sourceAssetId: asset?.id || '',
        sourceName: asset?.name || existingScene?.sourceName || `Chưa có cảnh ${idx + 1}`,
        sourceType: asset?.type === 'image' ? 'image' : 'video',
        sourceOrigin: existingScene?.sourceOrigin || 'project',
        footageGroup: asset
          ? footageGroupMap[asset.id] ?? existingScene?.footageGroup ?? 'untagged'
          : 'untagged',
        sourceTotalDuration: srcTotal,
        inPoint: roundTime(inPt),
        outPoint: Math.max(roundTime(inPt + 0.25), outPt),
        duration: slotDur,
        speed: existingScene?.speed ?? 1,
        loop: needsLoop,
        muteOriginalAudio: template.muteOriginalAudio,
        volume: template.muteOriginalAudio ? 0 : 1,
        fit: existingScene?.fit ?? 'cover',
        transitionIn: existingScene?.transitionIn ?? 'none',
        transitionDuration: existingScene?.transitionDuration ?? 0,
        shortFootageWarning: needsLoop
          ? `Footage (${srcTotal.toFixed(1)}s) ngắn hơn thời lượng cảnh mẫu (${slotDur.toFixed(1)}s)`
          : undefined,
      };
    });
  }

  return {
    ...targetVideo,
    aspectRatio: template.aspectRatio,
    exportResolution: template.exportResolution,
    fps: template.fps,
    profileId: template.profileId,
    profileName: template.profileName,
    profilePattern: template.profilePattern,
    muteOriginalAudio: template.muteOriginalAudio,
    appliedTemplateId: template.id,
    appliedTemplateName: template.name,
    editStatus: 'edited',
    isCompletedMarked: false,
    scenes: nextScenes,
    intro: JSON.parse(JSON.stringify(template.intro)),
    outro: JSON.parse(JSON.stringify(template.outro)),
    title: JSON.parse(JSON.stringify(template.title)),
    overlays: JSON.parse(JSON.stringify(template.overlays)).map(
      (ov: BatchOverlayLayerItem) => ({ ...ov, id: generateId('ovl') })
    ),
    voice: JSON.parse(JSON.stringify(template.voice)),
    music: JSON.parse(JSON.stringify(template.music)),
    lut: JSON.parse(JSON.stringify(template.lut)),
    endingTransition: template.endingTransition,
    endingDurationSec: template.endingDurationSec,
    updatedAt: Date.now(),
  };
}

