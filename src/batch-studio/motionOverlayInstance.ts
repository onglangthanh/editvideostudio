import {
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
  MotionTitleImageSlotRenderData,
} from '../motion-title-studio/types';
import { saveMediaBlobToDb } from '../project-manager/indexedDbStorage';
import type { AspectRatio, MediaAsset } from '../types/studio';
import { DEFAULT_EDITABLE_PROPERTIES, UniversalImageSlot } from '../unified-motion/motionSlotTypes';
import {
  ensureUniversalSlotGovernance,
  universalToMotionGraphic,
  universalToMotionTitle,
} from '../unified-motion/universalAdapter';
import type { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { generateId, roundTime } from '../utils/timecode';
import type {
  BatchMotionImageSlotValue,
  BatchMotionTemplateInstance,
  BatchMotionTextSlotValue,
  BatchOverlayLayerItem,
} from './types';

export function mapVideoAspectToMotionPreset(aspectRatio: AspectRatio): MotionTitleAspectRatio {
  if (aspectRatio === '9:16' || aspectRatio === '4:5') return '9:16';
  if (aspectRatio === '1:1') return '1:1';
  return '16:9';
}

export function isTemplateAspectRatioSupported(
  tpl: UniversalMotionTemplate,
  videoAspectRatio: AspectRatio
): { supported: boolean; mappedRatio: MotionTitleAspectRatio } {
  const mapped = mapVideoAspectToMotionPreset(videoAspectRatio);
  const supportedList = tpl.aspectRatios || tpl.canvas?.supportedAspectRatios || ['16:9', '9:16', '1:1'];
  if (videoAspectRatio === '4:5') {
    return {
      supported: supportedList.includes('9:16') || supportedList.includes('1:1'),
      mappedRatio: supportedList.includes('9:16') ? '9:16' : '1:1',
    };
  }
  return {
    supported: supportedList.includes(mapped) || supportedList.includes('custom'),
    mappedRatio: supportedList.includes(mapped)
      ? mapped
      : (tpl.canvas?.defaultAspectRatio as MotionTitleAspectRatio) || mapped,
  };
}

export function createMotionTemplateInstance(
  rawTpl: UniversalMotionTemplate,
  initialTextOverrides?: { line1?: string; line2?: string }
): BatchMotionTemplateInstance {
  const tpl = ensureUniversalSlotGovernance(
    JSON.parse(JSON.stringify(rawTpl)) as UniversalMotionTemplate
  );
  const now = Date.now();
  const textSlotValues: Record<string, BatchMotionTextSlotValue> = {};
  const imageSlotValues: Record<string, BatchMotionImageSlotValue> = {};

  tpl.textSlots.forEach((slot, idx) => {
    let val = slot.defaultText ?? '';
    if (idx === 0 && initialTextOverrides?.line1?.trim()) {
      val = initialTextOverrides.line1.trim();
    } else if (idx === 1 && initialTextOverrides?.line2?.trim()) {
      val = initialTextOverrides.line2.trim();
    }
    textSlotValues[slot.id] = {
      text: slot.maxLength > 0 ? val.slice(0, slot.maxLength) : val,
      fontFamily: slot.fontFamily,
      fontSize: slot.fontSize,
      color: slot.color,
    };
  });

  tpl.imageSlots.forEach((slot) => {
    imageSlotValues[slot.id] = {
      sourceKind: slot.defaultSrc ? 'default' : 'default',
      dataUrl: slot.defaultSrc || undefined,
      fitMode: slot.fitMode || 'cover',
      crop: {
        zoom: 1,
        panX: 0,
        panY: 0,
      },
    };
  });

  return {
    instanceId: generateId('mti'),
    templateId: tpl.metadata.id,
    templateName: tpl.metadata.name,
    assetType: tpl.assetType || (tpl.kind === 'motion_graphic' ? 'motion_graphic' : 'title_animation'),
    templateVersion: Math.max(1, tpl.batchGovernance?.version ?? tpl.metadata.version ?? 1),
    templateSnapshot: tpl,
    textSlotValues,
    imageSlotValues,
    speedMultiplier: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function resetMotionTemplateInstance(
  instance: BatchMotionTemplateInstance
): BatchMotionTemplateInstance {
  const fresh = createMotionTemplateInstance(instance.templateSnapshot);
  return {
    ...fresh,
    instanceId: instance.instanceId,
    createdAt: instance.createdAt,
    updatedAt: Date.now(),
  };
}

export function buildOverlayLayerItemFromUniversalTemplate(
  rawTpl: UniversalMotionTemplate,
  options?: {
    startTime?: number;
    maxDurationHint?: number;
    layerOrder?: number;
    displayModeOverride?: 'overlay' | 'insert';
    line1?: string;
    line2?: string;
  }
): BatchOverlayLayerItem {
  const tpl = ensureUniversalSlotGovernance(rawTpl);
  const instance = createMotionTemplateInstance(tpl, {
    line1: options?.line1,
    line2: options?.line2,
  });
  const allowedModes = tpl.displayModeConfig?.allowedModes ?? ['overlay', 'insert'];
  const defaultMode = tpl.displayModeConfig?.defaultMode ?? 'overlay';
  const displayMode = options?.displayModeOverride
    ? options.displayModeOverride
    : allowedModes.includes(defaultMode)
      ? defaultMode
      : allowedModes[0] || 'overlay';

  const baseDur = roundTime(Math.max(0.8, tpl.composition.durationSec || 4));
  const dur =
    displayMode === 'insert'
      ? baseDur
      : roundTime(
          Math.max(
            0.8,
            options?.maxDurationHint ? Math.min(options.maxDurationHint, baseDur) : baseDur
          )
        );

  return {
    id: generateId('ovl'),
    choiceId: `tpl_motion:${tpl.metadata.id}`,
    label: tpl.metadata.name,
    sourceType: 'template',
    startTime: roundTime(Math.max(0, options?.startTime ?? 0)),
    durationSec: dur,
    x: 50,
    y: 50,
    scale: 100,
    opacity: 1,
    blendMode: 'source-over',
    rotation: 0,
    fadeInSec: 0.15,
    fadeOutSec: 0.15,
    endHandling: displayMode === 'insert' ? 'duration' : 'stop_before_outro',
    enabled: true,
    displayMode,
    insertPlacement: 'after_intro',
    layerOrder: options?.layerOrder ?? 10,
    speedMultiplier: 1,
    aspectOverrideMode: 'auto',
    templateInstance: instance,
  };
}

export async function fileToBatchImageSlotUpload(
  file: File,
  slot: UniversalImageSlot
): Promise<BatchMotionImageSlotValue> {
  const maxMb = Math.max(1, slot.maxFileSizeMb || 10);
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(
      `Ảnh "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB) vượt giới hạn ${maxMb} MB của vùng ảnh "${slot.label}".`
    );
  }
  const mediaId = generateId('ovimg');
  await saveMediaBlobToDb(mediaId, file, file.name);

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Không thể đọc dữ liệu ảnh.'));
        return;
      }
      if (typeof Image === 'undefined') {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 1600;
        if (img.naturalWidth <= maxSide && img.naturalHeight <= maxSide && file.size <= 1_800_000) {
          resolve(rawUrl);
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(1, img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const keepPng = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/svg+xml';
        resolve(canvas.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.9));
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.onerror = () => reject(new Error('Lỗi đọc file ảnh.'));
    reader.readAsDataURL(file);
  });

  return {
    sourceKind: 'upload',
    mediaId,
    dataUrl,
    fileName: file.name,
    mimeType: file.type || 'image/png',
    fitMode: slot.fitMode || 'cover',
    crop: {
      zoom: 1,
      panX: 0,
      panY: 0,
    },
  };
}

export function buildMotionTitlePayloadFromOverlayItem(
  ov: BatchOverlayLayerItem,
  videoAspectRatio: AspectRatio,
  mediaById?: Map<string, MediaAsset>,
  brandAssetUrlMap?: Map<string, string>
): MotionTitleClipPayload | null {
  const inst = ov.templateInstance;
  if (!inst || !inst.templateSnapshot) return null;

  const tpl = ensureUniversalSlotGovernance(inst.templateSnapshot);
  const mtSnapshot = universalToMotionTitle(tpl);
  const ratioCheck = isTemplateAspectRatioSupported(tpl, videoAspectRatio);
  const isInsertMode = ov.displayMode === 'insert';

  const userValues: Record<string, string> = {};
  const userColors: Record<string, string> = {};
  const userLogos: Record<string, string> = {};
  const textFontOverrides: Record<string, string> = {};
  const textColorOverrides: Record<string, string> = {};
  const textSizeOverrides: Record<string, number> = {};
  const imageSlotsData: Record<string, MotionTitleImageSlotRenderData> = {};

  for (const field of tpl.editableFields || []) {
    if (field.type === 'color') userColors[field.key] = field.defaultValue;
    else if (field.type === 'logo' || field.type === 'image') {
      if (field.defaultValue) userLogos[field.key] = field.defaultValue;
    } else {
      userValues[field.key] = field.defaultValue;
    }
  }

  for (const slot of tpl.textSlots) {
    const v = inst.textSlotValues[slot.id];
    const txt = v ? v.text : slot.defaultText;
    userValues[slot.fieldKey] = txt;
    if (slot.layerId) {
      userValues[slot.layerId] = txt;
    }
    if (v?.fontFamily) {
      textFontOverrides[slot.fieldKey] = v.fontFamily;
      if (slot.layerId) textFontOverrides[slot.layerId] = v.fontFamily;
    }
    if (v?.color) {
      textColorOverrides[slot.fieldKey] = v.color;
      if (slot.layerId) textColorOverrides[slot.layerId] = v.color;
    }
    if (v?.fontSize) {
      textSizeOverrides[slot.fieldKey] = v.fontSize;
      if (slot.layerId) textSizeOverrides[slot.layerId] = v.fontSize;
    }
  }

  for (const slot of tpl.imageSlots) {
    const val = inst.imageSlotValues[slot.id];
    let resolvedSrc = val?.dataUrl || '';
    if (!resolvedSrc && val?.mediaId && mediaById) {
      const m = mediaById.get(val.mediaId);
      resolvedSrc = m?.objectUrl || m?.thumbnailUrl || '';
    }
    if (!resolvedSrc && val?.brandAssetId && brandAssetUrlMap) {
      resolvedSrc = brandAssetUrlMap.get(val.brandAssetId) || '';
    }
    if (!resolvedSrc) {
      resolvedSrc = slot.defaultSrc || '';
    }
    if (resolvedSrc) {
      userLogos[slot.fieldKey] = resolvedSrc;
      if (slot.layerId) userLogos[slot.layerId] = resolvedSrc;
    }
    const renderEntry: MotionTitleImageSlotRenderData = {
      src: resolvedSrc,
      fitMode: val?.fitMode || slot.fitMode || 'cover',
      crop: {
        zoom: Math.max(0.5, Math.min(3.5, val?.crop?.zoom ?? 1)),
        panX: Math.max(-100, Math.min(100, val?.crop?.panX ?? 0)),
        panY: Math.max(-100, Math.min(100, val?.crop?.panY ?? 0)),
      },
    };
    imageSlotsData[slot.id] = renderEntry;
    imageSlotsData[slot.fieldKey] = renderEntry;
    if (slot.layerId) imageSlotsData[slot.layerId] = renderEntry;
    if (typeof slot.photoIndex === 'number') {
      imageSlotsData[`photo_${slot.photoIndex}`] = renderEntry;
    }
  }

  const mgSnapshot =
    inst.assetType === 'motion_graphic' ? universalToMotionGraphic(tpl) : undefined;
  const forceTransparentBg = isInsertMode
    ? false
    : tpl.displayModeConfig?.supportsAlpha !== false;

  return {
    templateId: tpl.metadata.id,
    assetType: inst.assetType,
    templateSnapshot: mtSnapshot,
    motionGraphicSnapshot: mgSnapshot,
    aspectRatio: ratioCheck.mappedRatio,
    userValues,
    userColors,
    userLogos,
    textFontOverrides,
    textColorOverrides,
    textSizeOverrides,
    imageSlotsData,
    selectedVariantId:
      tpl.animation?.defaultVariantId || tpl.composition?.allowedAnimationVariants?.[0]?.id,
    userSpeedMultiplier: Math.max(0.3, Math.min(3, inst.speedMultiplier || ov.speedMultiplier || 1)),
    userDurationSec: ov.durationSec,
    forceTransparentBg,
  };
}

export function hasMissingRequiredImageSlots(ov: BatchOverlayLayerItem): string[] {
  const inst = ov.templateInstance;
  if (!inst) return [];
  const tpl = ensureUniversalSlotGovernance(inst.templateSnapshot);
  const missing: string[] = [];
  for (const slot of tpl.imageSlots) {
    if (!slot.required) continue;
    const val = inst.imageSlotValues[slot.id];
    const hasImg = Boolean(
      (val?.dataUrl && val.dataUrl.trim()) ||
        (val?.mediaId && val.mediaId.trim()) ||
        (val?.brandAssetId && val.brandAssetId.trim()) ||
        (slot.defaultSrc && slot.defaultSrc.trim())
    );
    if (!hasImg) {
      missing.push(slot.label || slot.fieldKey);
    }
  }
  return missing;
}

export function getOverlayEditablePermissions(ov: BatchOverlayLayerItem) {
  return (
    ov.templateInstance?.templateSnapshot?.editableProperties ?? DEFAULT_EDITABLE_PROPERTIES
  );
}
