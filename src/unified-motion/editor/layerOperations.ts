import { MotionTitleAspectRatio, MotionTitleLayerType } from '../../motion-title-studio/types';
import { UniversalLayerRecord, UniversalMotionTemplate } from '../universalTypes';

export function makeUniqueLayerId(prefix = 'layer'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createDefaultUniversalLayer(
  type: MotionTitleLayerType,
  zIndex: number,
  aspectRatio: MotionTitleAspectRatio = '16:9'
): UniversalLayerRecord {
  const id = makeUniqueLayerId(type);
  const isVertical = aspectRatio === '9:16';

  const baseAnim = {
    delaySec: 0.1,
    inDuration: 0.55,
    holdDuration: 2.5,
    autoHold: true,
    outDuration: 0.45,
    inEasing: 'easeOut' as const,
    outEasing: 'easeInOut' as const,
    technique: 'directional_motion' as const,
    fromY: 4,
    fromOpacity: 0,
    toOpacity: 0,
  };

  if (type === 'text') {
    return {
      id,
      name: 'Văn bản mới',
      type: 'text',
      zIndex,
      visible: true,
      locked: false,
      properties: {
        position: { x: 50, y: 50 },
        size: { width: isVertical ? 80 : 58, height: 14 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          fill: '#F5F5F7',
          opacity: 1,
        },
        textStyle: {
          text: 'TIÊU ĐỀ CHUYỂN ĐỘNG',
          fontFamily: 'Be Vietnam Pro',
          fontWeight: '700',
          fontSize: isVertical ? 54 : 62,
          lineHeight: 1.15,
          letterSpacingPx: 0,
          textAlign: 'center',
          verticalAlign: 'middle',
          autoWrap: true,
          autoFit: true,
          staggerMode: 'word',
          staggerStepSec: 0.06,
          staggerOffsetY: 3,
          staggerOpacityFrom: 0,
        },
      },
      animation: {
        ...baseAnim,
        technique: 'stagger',
      },
    };
  }

  if (type === 'line') {
    return {
      id,
      name: 'Đường kẻ nhấn',
      type: 'line',
      zIndex,
      visible: true,
      locked: false,
      properties: {
        position: { x: 50, y: 58 },
        size: { width: 32, height: 1 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          strokeColor: '#D4A359',
          strokeWidth: 4,
          strokeCap: 'round',
          opacity: 1,
          trimStart: 0,
          trimEnd: 1,
        },
      },
      animation: {
        ...baseAnim,
        technique: 'trim_path',
        fromY: 0,
        fromTrimEnd: 0,
        toTrimEnd: 0,
      },
    };
  }

  if (type === 'circle') {
    return {
      id,
      name: 'Hình tròn',
      type: 'circle',
      zIndex,
      visible: true,
      locked: false,
      properties: {
        position: { x: 50, y: 50 },
        size: { width: isVertical ? 26 : 16, height: isVertical ? 15 : 28 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          fill: 'rgba(212,163,89,0.18)',
          strokeColor: '#D4A359',
          strokeWidth: 3,
          opacity: 1,
        },
      },
      animation: {
        ...baseAnim,
        technique: 'scale_overshoot',
        fromScaleX: 0.4,
        fromScaleY: 0.4,
        inEasing: 'backOut',
      },
    };
  }

  if (type === 'svg_path') {
    return {
      id,
      name: 'Đường vẽ Path',
      type: 'svg_path',
      zIndex,
      visible: true,
      locked: false,
      properties: {
        position: { x: 50, y: 50 },
        size: { width: 24, height: 24 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          fill: 'transparent',
          strokeColor: '#D4A359',
          strokeWidth: 4,
          opacity: 1,
          pathData: 'M 10 80 Q 50 10 90 80',
          trimStart: 0,
          trimEnd: 1,
        },
      },
      animation: {
        ...baseAnim,
        technique: 'trim_path',
        fromTrimEnd: 0,
        toTrimEnd: 0,
      },
    };
  }

  if (type === 'logo' || type === 'image') {
    return {
      id,
      name: type === 'logo' ? 'Logo thương hiệu' : 'Hình ảnh mới',
      type,
      zIndex,
      visible: true,
      locked: false,
      properties: {
        position: { x: 50, y: 34 },
        size: { width: isVertical ? 22 : 14, height: isVertical ? 12 : 20 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          fill: '#D4A359',
          strokeColor: '#F5F5F7',
          opacity: 1,
          borderRadius: 14,
          imageFit: 'contain',
        },
      },
      animation: {
        ...baseAnim,
        technique: 'scale_overshoot',
        fromScaleX: 0.75,
        fromScaleY: 0.75,
      },
    };
  }

  if (type === 'shape' || type === 'decorative') {
    return {
      id,
      name: type === 'decorative' ? 'Chi tiết trang trí' : 'Khối hình học',
      type,
      zIndex,
      visible: true,
      locked: false,
      properties: {
        position: { x: 50, y: 50 },
        size: { width: 22, height: 22 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          fill: type === 'decorative' ? 'transparent' : 'rgba(212,163,89,0.22)',
          strokeColor: '#D4A359',
          strokeWidth: 3,
          opacity: 0.9,
          shapePreset: type === 'decorative' ? 'corner_brackets' : 'hexagon',
          sides: 6,
        },
      },
      animation: {
        ...baseAnim,
        technique: 'geometric_assembly',
        fromScaleX: 0.7,
        fromScaleY: 0.7,
      },
    };
  }

  // Default: rect
  return {
    id,
    name: 'Khung nền / Thẻ',
    type: 'rect',
    zIndex,
    visible: true,
    locked: false,
    properties: {
      position: { x: 50, y: 50 },
      size: { width: 42, height: 18 },
      anchorPoint: { x: 0.5, y: 0.5 },
      rotation: 0,
      style: {
        fill: '#14171F',
        strokeColor: '#D4A359',
        strokeWidth: 2,
        borderRadius: 12,
        opacity: 0.94,
      },
    },
    animation: {
      ...baseAnim,
      technique: 'mask_reveal',
      maskMode: 'wipe_left',
    },
  };
}

export function getLayerCenterAndSize(
  layer: UniversalLayerRecord,
  aspectRatio: MotionTitleAspectRatio
): { x: number; y: number; width: number; height: number } {
  const ov = layer.aspectOverrides?.[aspectRatio];
  return {
    x: ov?.x ?? layer.properties.position.x,
    y: ov?.y ?? layer.properties.position.y,
    width: ov?.width ?? layer.properties.size.width,
    height: ov?.height ?? layer.properties.size.height,
  };
}

export function patchLayerTransformForAspect(
  layer: UniversalLayerRecord,
  aspectRatio: MotionTitleAspectRatio,
  patch: Partial<{ x: number; y: number; width: number; height: number; rotation: number }>
): UniversalLayerRecord {
  const hasAspectOv = Boolean(layer.aspectOverrides?.[aspectRatio]);
  const nextPos = {
    x: patch.x ?? layer.properties.position.x,
    y: patch.y ?? layer.properties.position.y,
  };
  const nextSize = {
    width: patch.width !== undefined ? Math.max(0.5, Math.min(100, patch.width)) : layer.properties.size.width,
    height: patch.height !== undefined ? Math.max(0.5, Math.min(100, patch.height)) : layer.properties.size.height,
  };
  const nextAspectOverrides = hasAspectOv
    ? {
        ...layer.aspectOverrides,
        [aspectRatio]: {
          ...layer.aspectOverrides![aspectRatio],
          ...(patch.x !== undefined ? { x: patch.x } : {}),
          ...(patch.y !== undefined ? { y: patch.y } : {}),
          ...(patch.width !== undefined ? { width: nextSize.width } : {}),
          ...(patch.height !== undefined ? { height: nextSize.height } : {}),
        },
      }
    : layer.aspectOverrides;

  return {
    ...layer,
    properties: {
      ...layer.properties,
      position: hasAspectOv ? layer.properties.position : nextPos,
      size: hasAspectOv ? layer.properties.size : nextSize,
      rotation: patch.rotation !== undefined ? patch.rotation : layer.properties.rotation,
    },
    aspectOverrides: nextAspectOverrides,
  };
}

export type LayerAlignmentKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export function alignSelectedLayers(
  layers: UniversalLayerRecord[],
  selectedIds: string[],
  alignment: LayerAlignmentKind,
  aspectRatio: MotionTitleAspectRatio
): UniversalLayerRecord[] {
  const targetSet = new Set(selectedIds);
  const targets = layers.filter((l) => targetSet.has(l.id) && !l.locked);
  if (targets.length === 0) return layers;

  // Align to canvas when 1 layer is selected; align to selection bounds when >= 2 layers are selected
  let minLeft = 0;
  let maxRight = 100;
  let minTop = 0;
  let maxBottom = 100;

  if (targets.length >= 2) {
    minLeft = 100;
    maxRight = 0;
    minTop = 100;
    maxBottom = 0;
    for (const t of targets) {
      const box = getLayerCenterAndSize(t, aspectRatio);
      minLeft = Math.min(minLeft, box.x - box.width * 0.5);
      maxRight = Math.max(maxRight, box.x + box.width * 0.5);
      minTop = Math.min(minTop, box.y - box.height * 0.5);
      maxBottom = Math.max(maxBottom, box.y + box.height * 0.5);
    }
  }

  const midX = (minLeft + maxRight) * 0.5;
  const midY = (minTop + maxBottom) * 0.5;

  return layers.map((l) => {
    if (!targetSet.has(l.id) || l.locked) return l;
    const box = getLayerCenterAndSize(l, aspectRatio);
    let nextX = box.x;
    let nextY = box.y;
    if (alignment === 'left') nextX = minLeft + box.width * 0.5;
    if (alignment === 'center') nextX = midX;
    if (alignment === 'right') nextX = maxRight - box.width * 0.5;
    if (alignment === 'top') nextY = minTop + box.height * 0.5;
    if (alignment === 'middle') nextY = midY;
    if (alignment === 'bottom') nextY = maxBottom - box.height * 0.5;
    return patchLayerTransformForAspect(l, aspectRatio, {
      x: Number(nextX.toFixed(2)),
      y: Number(nextY.toFixed(2)),
    });
  });
}

export function distributeSelectedLayers(
  layers: UniversalLayerRecord[],
  selectedIds: string[],
  axis: 'horizontal' | 'vertical',
  aspectRatio: MotionTitleAspectRatio
): UniversalLayerRecord[] {
  const targetSet = new Set(selectedIds);
  const targets = layers
    .filter((l) => targetSet.has(l.id) && !l.locked && l.type !== 'group')
    .map((l) => ({ layer: l, box: getLayerCenterAndSize(l, aspectRatio) }));
  if (targets.length < 3) return layers;

  targets.sort((a, b) => (axis === 'horizontal' ? a.box.x - b.box.x : a.box.y - b.box.y));
  const first = targets[0].box;
  const last = targets[targets.length - 1].box;
  const span = axis === 'horizontal' ? last.x - first.x : last.y - first.y;
  const step = span / (targets.length - 1);

  const updates = new Map<string, { x?: number; y?: number }>();
  targets.forEach((item, idx) => {
    if (idx === 0 || idx === targets.length - 1) return;
    if (axis === 'horizontal') {
      updates.set(item.layer.id, { x: Number((first.x + step * idx).toFixed(2)) });
    } else {
      updates.set(item.layer.id, { y: Number((first.y + step * idx).toFixed(2)) });
    }
  });

  return layers.map((l) => {
    const upd = updates.get(l.id);
    return upd ? patchLayerTransformForAspect(l, aspectRatio, upd) : l;
  });
}

export function groupSelectedLayers(
  layers: UniversalLayerRecord[],
  selectedIds: string[],
  aspectRatio: MotionTitleAspectRatio
): { layers: UniversalLayerRecord[]; groupId: string | null } {
  const selSet = new Set(selectedIds);
  const children = layers.filter((l) => selSet.has(l.id) && l.type !== 'group');
  if (children.length < 2) return { layers, groupId: null };

  let minX = 100;
  let maxX = 0;
  let minY = 100;
  let maxY = 0;
  let maxZ = 1;
  for (const c of children) {
    const b = getLayerCenterAndSize(c, aspectRatio);
    minX = Math.min(minX, b.x - b.width * 0.5);
    maxX = Math.max(maxX, b.x + b.width * 0.5);
    minY = Math.min(minY, b.y - b.height * 0.5);
    maxY = Math.max(maxY, b.y + b.height * 0.5);
    maxZ = Math.max(maxZ, c.zIndex);
  }

  const groupId = makeUniqueLayerId('grp');
  const childIds = children.map((c) => c.id);
  const groupLayer: UniversalLayerRecord = {
    id: groupId,
    name: `Nhóm (${children.length} layer)`,
    type: 'group',
    zIndex: maxZ + 1,
    visible: true,
    locked: false,
    childrenIds: childIds,
    properties: {
      position: { x: Number(((minX + maxX) * 0.5).toFixed(2)), y: Number(((minY + maxY) * 0.5).toFixed(2)) },
      size: { width: Math.max(4, Number((maxX - minX).toFixed(2))), height: Math.max(4, Number((maxY - minY).toFixed(2))) },
      anchorPoint: { x: 0.5, y: 0.5 },
      rotation: 0,
      style: { opacity: 1 },
    },
    animation: {
      delaySec: 0,
      inDuration: 0.05,
      holdDuration: 10,
      autoHold: true,
      outDuration: 0.05,
      inEasing: 'linear',
      outEasing: 'linear',
      technique: 'directional_motion',
      fromOpacity: 1,
      toOpacity: 1,
    },
  };

  const nextLayers = layers.map((l) =>
    selSet.has(l.id) && l.type !== 'group' ? { ...l, groupId } : l
  );
  nextLayers.push(groupLayer);
  return { layers: normalizeLayerZOrder(nextLayers), groupId };
}

export function ungroupSelectedLayers(
  layers: UniversalLayerRecord[],
  selectedIds: string[]
): { layers: UniversalLayerRecord[]; ungroupedChildIds: string[] } {
  const selSet = new Set(selectedIds);
  const groupsToDissolve = new Set<string>();

  for (const l of layers) {
    if (selSet.has(l.id)) {
      if (l.type === 'group') groupsToDissolve.add(l.id);
      else if (l.groupId) groupsToDissolve.add(l.groupId);
    }
  }
  if (groupsToDissolve.size === 0) return { layers, ungroupedChildIds: [] };

  const freedIds: string[] = [];
  const nextLayers = layers
    .filter((l) => !(l.type === 'group' && groupsToDissolve.has(l.id)))
    .map((l) => {
      if (l.groupId && groupsToDissolve.has(l.groupId)) {
        freedIds.push(l.id);
        return { ...l, groupId: undefined };
      }
      return l;
    });

  return { layers: normalizeLayerZOrder(nextLayers), ungroupedChildIds: freedIds };
}

export function normalizeLayerZOrder(layers: UniversalLayerRecord[]): UniversalLayerRecord[] {
  const sorted = [...layers].sort((a, b) => a.zIndex - b.zIndex);
  return sorted.map((l, idx) => ({ ...l, zIndex: idx + 1 }));
}

export function duplicateLayersList(
  layers: UniversalLayerRecord[],
  ids: string[],
  offsetPct = 2.5
): { layers: UniversalLayerRecord[]; duplicatedIds: string[] } {
  const targetSet = new Set(ids);
  const toDup = layers.filter((l) => targetSet.has(l.id) && l.type !== 'group');
  if (toDup.length === 0) return { layers, duplicatedIds: [] };

  let maxZ = layers.reduce((m, l) => Math.max(m, l.zIndex), 0);
  const created: UniversalLayerRecord[] = toDup.map((src) => {
    maxZ += 1;
    const copy = JSON.parse(JSON.stringify(src)) as UniversalLayerRecord;
    copy.id = makeUniqueLayerId(copy.type);
    copy.name = `${copy.name} (Bản sao)`;
    copy.zIndex = maxZ;
    copy.locked = false;
    copy.groupId = undefined;
    copy.properties.position.x = Math.min(96, copy.properties.position.x + offsetPct);
    copy.properties.position.y = Math.min(96, copy.properties.position.y + offsetPct);
    return copy;
  });

  return {
    layers: normalizeLayerZOrder([...layers, ...created]),
    duplicatedIds: created.map((c) => c.id),
  };
}

export function syncTemplateDerivedFields(tpl: UniversalMotionTemplate): UniversalMotionTemplate {
  const groups = tpl.layers
    .filter((l) => l.type === 'group')
    .map((g) => ({
      id: g.id,
      name: g.name,
      childrenIds: tpl.layers.filter((c) => c.groupId === g.id).map((c) => c.id),
      visible: g.visible,
      locked: g.locked,
    }));

  const keyframes = tpl.layers
    .filter((l) => l.animation.keyframes && l.animation.keyframes.length > 0)
    .map((l) => ({
      layerId: l.id,
      keyframes: l.animation.keyframes!,
    }));

  const fontMap = new Map<string, { weights: Set<string>; layers: Set<string> }>();
  for (const l of tpl.layers) {
    const fam = l.properties.textStyle?.fontFamily?.trim();
    if (fam) {
      const entry = fontMap.get(fam) ?? { weights: new Set(), layers: new Set() };
      entry.weights.add(l.properties.textStyle?.fontWeight || '600');
      entry.layers.add(l.id);
      fontMap.set(fam, entry);
    }
  }

  return {
    ...tpl,
    metadata: {
      ...tpl.metadata,
      updatedAt: new Date().toISOString(),
    },
    groups,
    keyframes,
    timing: {
      ...tpl.timing,
      totalDurationSec: tpl.composition.durationSec,
      fps: tpl.composition.fps,
    },
    fonts: Array.from(fontMap.entries()).map(([family, info]) => ({
      family,
      weights: Array.from(info.weights),
      requiredByLayerIds: Array.from(info.layers),
    })),
  };
}
