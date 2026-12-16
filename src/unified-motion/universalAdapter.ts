import {
  MotionTemplateDefinition,
  MotionTemplateStatus as MotionGraphicStatus,
  normalizeMotionTemplate,
} from '../motion-studio/types';
import {
  DEFAULT_ANIMATION_VARIANTS,
  DEFAULT_DIMENSIONS,
  makeLockProfile,
} from '../motion-title-studio/catalog/templateBuilderUtils';
import {
  MotionEditableField,
  MotionLayerAnimation,
  MotionTemplateStatus as MotionTitleStatus,
  MotionTitleAspectRatio,
  MotionTitleCategory,
  MotionTitleLayer,
  MotionTitleSubCategory,
  MotionTitleTemplate,
} from '../motion-title-studio/types';
import {
  DEFAULT_EDITABLE_PROPERTIES,
  UniversalBatchGovernance,
  UniversalDisplayModeConfig,
  UniversalEditablePropertiesConfig,
  UniversalImageSlot,
  UniversalTextSlot,
} from './motionSlotTypes';
import {
  motionTitleLayerToUniversalLayer,
  UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
  UniversalFeatureFlag,
  UniversalLayerRecord,
  UniversalMotionTemplate,
  universalLayerToMotionTitleLayer,
  UniversalTemplateAssetRef,
  UniversalTemplateFontRef,
  UniversalTemplateGroupRecord,
} from './universalTypes';

function inferTextContentType(keyOrRole: string, idx: number): UniversalTextSlot['contentType'] {
  const s = keyOrRole.toLowerCase();
  if (s.includes('cta') || s.includes('action') || s.includes('button')) return 'cta';
  if (s.includes('sub') || s.includes('desc') || s.includes('note')) return 'subtitle';
  if (s.includes('tag') || s.includes('badge') || s.includes('eyebrow') || s.includes('label')) return 'label';
  if (s.includes('body') || s.includes('quote')) return 'body';
  return idx === 0 ? 'title' : 'subtitle';
}

export function deriveTitleAnimationSlots(
  tpl: MotionTitleTemplate
): {
  textSlots: UniversalTextSlot[];
  imageSlots: UniversalImageSlot[];
  editableProperties: UniversalEditablePropertiesConfig;
  displayModeConfig: UniversalDisplayModeConfig;
  batchGovernance: UniversalBatchGovernance;
} {
  const existingTextByKey = new Map<string, UniversalTextSlot>();
  for (const s of tpl.textSlots ?? []) {
    if (s.fieldKey) existingTextByKey.set(s.fieldKey, s);
    if (s.layerId) existingTextByKey.set(`layer:${s.layerId}`, s);
    existingTextByKey.set(s.id, s);
  }

  const textSlots: UniversalTextSlot[] = [];
  const seenTextKeys = new Set<string>();

  const textLayers = (tpl.layers || []).filter((l) => l.type === 'text');
  textLayers.forEach((layer, idx) => {
    const fieldKey = layer.textStyle?.fieldKey || `text_${layer.id}`;
    const matchingField = tpl.userEditableFields?.find(
      (f) => f.key === fieldKey || f.layerId === layer.id
    );
    const saved =
      existingTextByKey.get(`layer:${layer.id}`) || existingTextByKey.get(fieldKey);
    const rule = layer.customizationRule;
    const lockFont = Boolean(tpl.adminLockedFields?.fontFamily) || rule?.allowFontEdit === false;
    const lockColor = Boolean(tpl.adminLockedFields?.colors) || rule?.allowColorEdit === false;
    const lockEditable = Boolean(layer.locked) || rule?.locked || rule?.editable === false || rule?.allowTextEdit === false;

    seenTextKeys.add(fieldKey);
    textSlots.push({
      id: saved?.id || `ts_${layer.id}`,
      fieldKey,
      layerId: layer.id,
      label: saved?.label || matchingField?.label || layer.name || `Chữ ${idx + 1}`,
      defaultText:
        matchingField?.defaultValue ?? layer.textStyle?.text ?? saved?.defaultText ?? '',
      contentType:
        saved?.contentType || inferTextContentType(fieldKey || layer.name, idx),
      fontFamily: layer.textStyle?.fontFamily || saved?.fontFamily || 'Be Vietnam Pro',
      fontSize: Math.round(layer.textStyle?.fontSize || saved?.fontSize || 48),
      color: layer.style?.fill || saved?.color || '#FFFFFF',
      maxLength:
        saved?.maxLength || matchingField?.maxLength || layer.textStyle?.maxChars || 80,
      textAlign: layer.textStyle?.textAlign || saved?.textAlign || 'center',
      position: { x: layer.position.x, y: layer.position.y },
      editable: saved?.editable ?? !lockEditable,
      allowFontEdit: saved?.allowFontEdit ?? !lockFont,
      allowColorEdit: saved?.allowColorEdit ?? !lockColor,
      allowSizeEdit: saved?.allowSizeEdit ?? !lockEditable,
      required: saved?.required ?? false,
    });
  });

  for (const f of tpl.userEditableFields || []) {
    if ((f.type === 'text' || f.type === 'textarea') && !seenTextKeys.has(f.key)) {
      const saved = existingTextByKey.get(f.key);
      seenTextKeys.add(f.key);
      textSlots.push({
        id: saved?.id || `ts_${f.key}`,
        fieldKey: f.key,
        layerId: f.layerId,
        label: saved?.label || f.label,
        defaultText: f.defaultValue || saved?.defaultText || '',
        contentType: saved?.contentType || inferTextContentType(f.key, textSlots.length),
        fontFamily: saved?.fontFamily || 'Be Vietnam Pro',
        fontSize: saved?.fontSize || 48,
        color: saved?.color || '#FFFFFF',
        maxLength: saved?.maxLength || f.maxLength || 80,
        textAlign: saved?.textAlign || 'center',
        position: saved?.position || { x: 50, y: 50 },
        editable: saved?.editable ?? true,
        allowFontEdit: saved?.allowFontEdit ?? !tpl.adminLockedFields?.fontFamily,
        allowColorEdit: saved?.allowColorEdit ?? !tpl.adminLockedFields?.colors,
        allowSizeEdit: saved?.allowSizeEdit ?? true,
        required: saved?.required ?? false,
      });
    }
  }

  const existingImgByKey = new Map<string, UniversalImageSlot>();
  for (const s of tpl.imageSlots ?? []) {
    if (s.fieldKey) existingImgByKey.set(s.fieldKey, s);
    if (s.layerId) existingImgByKey.set(`layer:${s.layerId}`, s);
    existingImgByKey.set(s.id, s);
  }

  const imageSlots: UniversalImageSlot[] = [];
  const seenImgKeys = new Set<string>();
  const imgLayers = (tpl.layers || []).filter((l) => l.type === 'image' || l.type === 'logo');
  imgLayers.forEach((layer, idx) => {
    const fieldKey = layer.style?.imageFieldKey || `img_${layer.id}`;
    const matchingField = tpl.userEditableFields?.find(
      (f) => f.key === fieldKey || f.layerId === layer.id
    );
    const saved =
      existingImgByKey.get(`layer:${layer.id}`) || existingImgByKey.get(fieldKey);
    const defaultSrc = matchingField?.defaultValue || layer.style?.imageSrc || '';
    const w = Math.max(1, layer.size.width || 16);
    const h = Math.max(1, layer.size.height || 16);
    const ratioStr =
      saved?.aspectRatio ||
      (Math.abs(w - h) < 2 ? '1:1' : w > h ? '16:9' : '9:16');

    seenImgKeys.add(fieldKey);
    imageSlots.push({
      id: saved?.id || `is_${layer.id}`,
      fieldKey,
      layerId: layer.id,
      kind: layer.type === 'logo' ? 'logo' : 'image',
      label: saved?.label || matchingField?.label || layer.name || `Ảnh ${idx + 1}`,
      defaultSrc: defaultSrc || undefined,
      position: { x: layer.position.x, y: layer.position.y },
      size: { width: layer.size.width, height: layer.size.height },
      aspectRatio: ratioStr,
      fitMode:
        saved?.fitMode ||
        (layer.style?.imageFit === 'cover' ? 'cover' : 'contain'),
      allowUpload: saved?.allowUpload ?? true,
      allowLibraryPick: saved?.allowLibraryPick ?? true,
      maxFileSizeMb: saved?.maxFileSizeMb ?? 10,
      editable: saved?.editable ?? !(layer.locked || layer.customizationRule?.locked),
      required: saved?.required ?? (layer.type === 'image' && !defaultSrc),
    });
  });

  for (const f of tpl.userEditableFields || []) {
    if ((f.type === 'image' || f.type === 'logo') && !seenImgKeys.has(f.key)) {
      const saved = existingImgByKey.get(f.key);
      seenImgKeys.add(f.key);
      imageSlots.push({
        id: saved?.id || `is_${f.key}`,
        fieldKey: f.key,
        layerId: f.layerId,
        kind: f.type === 'logo' ? 'logo' : 'image',
        label: saved?.label || f.label,
        defaultSrc: f.defaultValue || undefined,
        position: saved?.position || { x: 50, y: 50 },
        size: saved?.size || { width: 22, height: 22 },
        aspectRatio: saved?.aspectRatio || '1:1',
        fitMode: saved?.fitMode || (f.type === 'logo' ? 'contain' : 'cover'),
        allowUpload: saved?.allowUpload ?? true,
        allowLibraryPick: saved?.allowLibraryPick ?? true,
        maxFileSizeMb: saved?.maxFileSizeMb ?? 10,
        editable: saved?.editable ?? true,
        required: saved?.required ?? (f.type === 'image' && !f.defaultValue),
      });
    }
  }

  const editableProperties: UniversalEditablePropertiesConfig = {
    ...DEFAULT_EDITABLE_PROPERTIES,
    allowFontChange: !tpl.adminLockedFields?.fontFamily,
    allowColorChange: !tpl.adminLockedFields?.colors,
    allowPositionChange: !tpl.adminLockedFields?.position,
    allowScaleChange: !tpl.adminLockedFields?.size,
    allowDurationChange: !tpl.adminLockedFields?.duration,
    allowSpeedChange: !tpl.adminLockedFields?.animation,
    ...(tpl.editableProperties || {}),
  };

  const isOverlayCategory =
    tpl.category === 'lower_thirds' ||
    tpl.category === 'callouts_labels' ||
    tpl.category === 'quote_statement' ||
    tpl.category === 'infographics_data';
  const hasTransparentBg = tpl.background?.mode === 'transparent';
  const defaultMode =
    tpl.displayModeConfig?.defaultMode ||
    (isOverlayCategory || hasTransparentBg ? 'overlay' : 'insert');
  const allowedModes =
    tpl.displayModeConfig?.allowedModes && tpl.displayModeConfig.allowedModes.length > 0
      ? [...tpl.displayModeConfig.allowedModes]
      : (['overlay', 'insert'] as const).slice();

  const displayModeConfig: UniversalDisplayModeConfig = {
    defaultMode,
    allowedModes,
    supportsAlpha:
      tpl.displayModeConfig?.supportsAlpha ??
      (hasTransparentBg || isOverlayCategory || tpl.allowBackgroundChange !== false),
  };

  const batchGovernance: UniversalBatchGovernance = {
    allowInBatch: tpl.batchGovernance?.allowInBatch ?? true,
    version: Math.max(1, tpl.batchGovernance?.version ?? tpl.version ?? 1),
  };

  return {
    textSlots,
    imageSlots,
    editableProperties,
    displayModeConfig,
    batchGovernance,
  };
}

export function deriveMotionGraphicSlots(
  tpl: MotionTemplateDefinition
): {
  textSlots: UniversalTextSlot[];
  imageSlots: UniversalImageSlot[];
  editableProperties: UniversalEditablePropertiesConfig;
  displayModeConfig: UniversalDisplayModeConfig;
  batchGovernance: UniversalBatchGovernance;
} {
  const existingTextByKey = new Map<string, UniversalTextSlot>();
  for (const s of tpl.textSlots ?? []) {
    if (s.fieldKey) existingTextByKey.set(s.fieldKey, s);
    existingTextByKey.set(s.id, s);
  }

  const textSlots: UniversalTextSlot[] = (tpl.textFields || []).map((tf, idx) => {
    const saved = existingTextByKey.get(tf.id) || existingTextByKey.get(`ts_mg_${tf.id}`);
    const baseSize = Math.round(
      44 * (tf.fontSizeScale ?? (tf.role === 'headline' ? 1.25 : 0.72))
    );
    const yDefault =
      tf.role === 'eyebrow'
        ? 14
        : tf.role === 'headline'
          ? 24
          : tf.role === 'subtitle'
            ? 80
            : tf.role === 'cta'
              ? 89
              : 18 + idx * 8;
    return {
      id: saved?.id || `ts_mg_${tf.id}`,
      fieldKey: tf.id,
      layerId: `mg_txt_${tf.id}`,
      label: saved?.label || tf.label || tf.role,
      defaultText: tf.defaultValue ?? saved?.defaultText ?? '',
      contentType: saved?.contentType || inferTextContentType(tf.role || tf.id, idx),
      fontFamily: tf.fontFamily || saved?.fontFamily || 'Be Vietnam Pro',
      fontSize: saved?.fontSize || baseSize,
      color: tf.color || tpl.sceneConfig?.background?.textColor || saved?.color || '#F5F5F7',
      maxLength: saved?.maxLength || tf.maxLength || 60,
      textAlign: saved?.textAlign || 'center',
      position: saved?.position || { x: 50, y: yDefault },
      editable: saved?.editable ?? !tf.locked,
      allowFontEdit: saved?.allowFontEdit ?? true,
      allowColorEdit: saved?.allowColorEdit ?? true,
      allowSizeEdit: saved?.allowSizeEdit ?? true,
      required: saved?.required ?? Boolean(tf.required),
    };
  });

  const existingImgByKey = new Map<string, UniversalImageSlot>();
  for (const s of tpl.imageSlots ?? []) {
    if (s.fieldKey) existingImgByKey.set(s.fieldKey, s);
    if (typeof s.photoIndex === 'number') existingImgByKey.set(`idx:${s.photoIndex}`, s);
    existingImgByKey.set(s.id, s);
  }

  const photoCount = Math.max(
    1,
    Math.round(tpl.photoSlots?.recommendedCount || tpl.photoSlots?.minCount || 1)
  );
  const imageSlots: UniversalImageSlot[] = [];

  for (let i = 0; i < photoCount; i++) {
    const fieldKey = `photo_${i}`;
    const saved =
      existingImgByKey.get(`idx:${i}`) ||
      existingImgByKey.get(fieldKey) ||
      existingImgByKey.get(`slot_photo_${i + 1}`);
    const label =
      saved?.label ||
      tpl.photoSlots?.slotLabels?.[i]?.trim() ||
      `Vùng ảnh #${i + 1}`;
    imageSlots.push({
      id: saved?.id || `slot_photo_${i + 1}`,
      fieldKey,
      photoIndex: i,
      kind: 'photo',
      label,
      defaultSrc: saved?.defaultSrc,
      position: saved?.position || { x: 50, y: 50 },
      size: saved?.size || { width: 42, height: 42 },
      aspectRatio: saved?.aspectRatio || tpl.photoSlots?.aspectHint || tpl.defaultAspectRatio || '1:1',
      fitMode: saved?.fitMode || 'cover',
      allowUpload: saved?.allowUpload ?? true,
      allowLibraryPick: saved?.allowLibraryPick ?? true,
      maxFileSizeMb: saved?.maxFileSizeMb ?? 10,
      editable: saved?.editable ?? true,
      required: saved?.required ?? true,
    });
  }

  if (tpl.logo?.enabled && tpl.logo?.allowedForUser) {
    const savedLogo = existingImgByKey.get('brand_logo') || existingImgByKey.get('slot_logo');
    imageSlots.push({
      id: savedLogo?.id || 'slot_logo',
      fieldKey: 'brand_logo',
      layerId: 'mg_logo',
      kind: 'logo',
      label: savedLogo?.label || 'Logo thương hiệu',
      defaultSrc: savedLogo?.defaultSrc,
      position: savedLogo?.position || { x: 86, y: 10 },
      size: savedLogo?.size || { width: Math.max(8, tpl.logo.scale), height: Math.max(8, tpl.logo.scale) },
      aspectRatio: savedLogo?.aspectRatio || '1:1',
      fitMode: savedLogo?.fitMode || 'contain',
      allowUpload: savedLogo?.allowUpload ?? true,
      allowLibraryPick: savedLogo?.allowLibraryPick ?? true,
      maxFileSizeMb: savedLogo?.maxFileSizeMb ?? 5,
      editable: savedLogo?.editable ?? true,
      required: savedLogo?.required ?? false,
    });
  }

  const editableProperties: UniversalEditablePropertiesConfig = {
    ...DEFAULT_EDITABLE_PROPERTIES,
    ...(tpl.editableProperties || {}),
  };

  const displayModeConfig: UniversalDisplayModeConfig = {
    defaultMode: tpl.displayModeConfig?.defaultMode || 'insert',
    allowedModes:
      tpl.displayModeConfig?.allowedModes && tpl.displayModeConfig.allowedModes.length > 0
        ? [...tpl.displayModeConfig.allowedModes]
        : ['insert', 'overlay'],
    supportsAlpha: tpl.displayModeConfig?.supportsAlpha ?? true,
  };

  const batchGovernance: UniversalBatchGovernance = {
    allowInBatch: tpl.batchGovernance?.allowInBatch ?? true,
    version: Math.max(1, tpl.batchGovernance?.version ?? tpl.version ?? 1),
  };

  return {
    textSlots,
    imageSlots,
    editableProperties,
    displayModeConfig,
    batchGovernance,
  };
}

export function ensureUniversalSlotGovernance(
  u: UniversalMotionTemplate
): UniversalMotionTemplate {
  if (u.textSlots && u.imageSlots && u.editableProperties && u.displayModeConfig && u.batchGovernance && u.assetType) {
    return u;
  }
  if (u.kind === 'motion_graphic' && u.legacySnapshot?.motionGraphic) {
    const derived = deriveMotionGraphicSlots(u.legacySnapshot.motionGraphic);
    return {
      ...u,
      assetType: 'motion_graphic',
      textSlots: u.textSlots ?? derived.textSlots,
      imageSlots: u.imageSlots ?? derived.imageSlots,
      editableProperties: u.editableProperties ?? derived.editableProperties,
      displayModeConfig: u.displayModeConfig ?? derived.displayModeConfig,
      batchGovernance: u.batchGovernance ?? derived.batchGovernance,
    };
  }
  const mt = universalToMotionTitle(u);
  const derived = deriveTitleAnimationSlots(mt);
  return {
    ...u,
    assetType: u.kind === 'motion_graphic' ? 'motion_graphic' : 'title_animation',
    textSlots: u.textSlots ?? derived.textSlots,
    imageSlots: u.imageSlots ?? derived.imageSlots,
    editableProperties: u.editableProperties ?? derived.editableProperties,
    displayModeConfig: u.displayModeConfig ?? derived.displayModeConfig,
    batchGovernance: u.batchGovernance ?? derived.batchGovernance,
  };
}

function collectFeaturesAndFonts(
  layers: UniversalLayerRecord[],
  extra?: { is3D?: boolean; hasPhotos?: boolean; hasAudio?: boolean }
): {
  features: UniversalFeatureFlag[];
  fonts: UniversalTemplateFontRef[];
  techniques: string[];
  easings: string[];
} {
  const features = new Set<UniversalFeatureFlag>();
  const fontMap = new Map<string, { weights: Set<string>; layers: Set<string> }>();
  const techniques = new Set<string>();
  const easings = new Set<string>();

  if (extra?.is3D) features.add('threejs_3d');
  if (extra?.hasPhotos) features.add('photo_slots');
  if (extra?.hasAudio) features.add('audio_bed');

  for (const l of layers) {
    if (l.type === 'group' || l.groupId) features.add('layer_groups');
    if (l.type === 'svg_path') features.add('svg_path');
    if (l.animation.keyframes && l.animation.keyframes.length > 0) features.add('keyframes');
    if (l.properties.textStyle?.staggerMode && l.properties.textStyle.staggerMode !== 'none') {
      features.add('staggered_typography');
    }
    if (
      l.animation.technique === 'trim_path' ||
      l.properties.style.trimStart !== undefined ||
      l.properties.style.trimEnd !== undefined
    ) {
      features.add('trim_path');
    }
    if (l.properties.style.morphTarget || l.animation.technique === 'shape_morph') {
      features.add('shape_morph');
    }
    if (l.properties.style.lightSweep?.enabled || l.animation.technique === 'light_sweep') {
      features.add('light_sweep');
    }
    if (l.animation.maskMode && l.animation.maskMode !== 'none') {
      features.add('mask_reveal');
    }
    if (l.properties.style.gradient) {
      features.add('gradient_fills');
    }

    if (l.properties.textStyle?.fontFamily) {
      const fam = l.properties.textStyle.fontFamily.trim();
      if (fam) {
        features.add('custom_fonts');
        const entry = fontMap.get(fam) ?? { weights: new Set<string>(), layers: new Set<string>() };
        entry.weights.add(l.properties.textStyle.fontWeight || '600');
        entry.layers.add(l.id);
        fontMap.set(fam, entry);
      }
    }

    if (l.animation.technique) techniques.add(l.animation.technique);
    if (l.animation.inEasing) easings.add(l.animation.inEasing);
    if (l.animation.outEasing) easings.add(l.animation.outEasing);
  }

  const fonts: UniversalTemplateFontRef[] = Array.from(fontMap.entries()).map(([family, info]) => ({
    family,
    weights: Array.from(info.weights),
    requiredByLayerIds: Array.from(info.layers),
  }));

  return {
    features: Array.from(features),
    fonts,
    techniques: Array.from(techniques),
    easings: Array.from(easings),
  };
}

function collectGroupsFromLayers(layers: UniversalLayerRecord[]): UniversalTemplateGroupRecord[] {
  const groups: UniversalTemplateGroupRecord[] = [];
  for (const l of layers) {
    if (l.type === 'group') {
      const explicitIds = Array.isArray(l.childrenIds) ? l.childrenIds : [];
      const linkedIds = layers.filter((c) => c.groupId === l.id).map((c) => c.id);
      const merged = Array.from(new Set([...explicitIds, ...linkedIds]));
      groups.push({
        id: l.id,
        name: l.name,
        childrenIds: merged,
        visible: l.visible,
        locked: l.locked,
      });
    }
  }
  return groups;
}

function collectAssetsFromLayersAndFields(
  layers: UniversalLayerRecord[],
  fields: MotionEditableField[]
): UniversalTemplateAssetRef[] {
  const assets: UniversalTemplateAssetRef[] = [];
  const seen = new Set<string>();

  for (const l of layers) {
    const uri = l.properties.style.imageSrc?.trim();
    if (uri && !seen.has(`${l.id}:${uri}`)) {
      seen.add(`${l.id}:${uri}`);
      assets.push({
        id: `asset_${l.id}`,
        kind: l.type === 'logo' ? 'logo' : 'image',
        label: l.name,
        mimeType: uri.startsWith('data:')
          ? uri.slice(5, uri.indexOf(';')) || 'image/png'
          : 'image/png',
        uri,
        layerId: l.id,
        fieldKey: l.properties.style.imageFieldKey,
      });
    }
  }

  for (const f of fields) {
    if ((f.type === 'logo' || f.type === 'image') && f.defaultValue?.trim()) {
      const uri = f.defaultValue.trim();
      if (!seen.has(`field:${f.key}:${uri}`)) {
        seen.add(`field:${f.key}:${uri}`);
        assets.push({
          id: `asset_field_${f.key}`,
          kind: f.type === 'logo' ? 'logo' : 'image',
          label: f.label,
          mimeType: uri.startsWith('data:')
            ? uri.slice(5, uri.indexOf(';')) || 'image/png'
            : 'image/png',
          uri,
          fieldKey: f.key,
          layerId: f.layerId,
        });
      }
    }
  }
  return assets;
}

export function motionTitleToUniversal(tpl: MotionTitleTemplate): UniversalMotionTemplate {
  const layers = tpl.layers.map(motionTitleLayerToUniversalLayer);
  const { features, fonts, techniques, easings } = collectFeaturesAndFonts(layers);
  const groups = collectGroupsFromLayers(layers);
  const assets = collectAssetsFromLayersAndFields(layers, tpl.userEditableFields);
  const keyframes = layers
    .filter((l) => l.animation.keyframes && l.animation.keyframes.length > 0)
    .map((l) => ({
      layerId: l.id,
      keyframes: JSON.parse(JSON.stringify(l.animation.keyframes)) as NonNullable<
        MotionLayerAnimation['keyframes']
      >,
    }));

  const derivedSlots = deriveTitleAnimationSlots(tpl);

  return {
    schemaVersion: UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
    kind: 'motion_title',
    assetType: 'title_animation',
    metadata: {
      id: tpl.id,
      code: tpl.id.slice(0, 12).toUpperCase(),
      name: tpl.name,
      category: tpl.category,
      subCategory: tpl.subCategory,
      description: tpl.description,
      designConcept: tpl.designConcept,
      designLanguage: tpl.designLanguage,
      layoutType: tpl.layoutType,
      qualityTier: tpl.qualityTier,
      entryDirection: tpl.entryDirection,
      exitDirection: tpl.exitDirection,
      tags: [
        tpl.category,
        tpl.subCategory,
        tpl.designLanguage ?? 'Editorial',
        tpl.rhythmPreset ?? '',
      ].filter(Boolean),
      author: 'Thiện Linh Studio',
      status: tpl.status,
      enabled: tpl.status === 'approved' || tpl.status === 'published',
      version: tpl.version,
      isBuiltIn: tpl.isBuiltIn,
      isFavorite: tpl.isFavorite,
      templateDomain: tpl.templateDomain,
      rhythmPreset: tpl.rhythmPreset,
      fontPairing: tpl.fontPairing ? { ...tpl.fontPairing } : undefined,
      allowCustomAspectRatio: tpl.allowCustomAspectRatio,
      allowBackgroundChange: tpl.allowBackgroundChange,
      createdAt: tpl.createdAt,
      updatedAt: tpl.updatedAt,
    },
    composition: {
      durationSec: tpl.duration,
      minDurationSec: Math.max(1, Number((tpl.duration * 0.5).toFixed(1))),
      maxDurationSec: Math.max(tpl.duration + 6, 30),
      fps: tpl.fps || 30,
      background: JSON.parse(JSON.stringify(tpl.background)),
      allowedAnimationVariants: JSON.parse(JSON.stringify(tpl.allowedAnimationVariants)),
    },
    canvas: {
      defaultAspectRatio: tpl.supportedAspectRatios[0] ?? '16:9',
      supportedAspectRatios: [...tpl.supportedAspectRatios],
      dimensions: JSON.parse(JSON.stringify(tpl.canvasDimensions || DEFAULT_DIMENSIONS)),
      customDimensions: tpl.customCanvasDimensions
        ? { ...tpl.customCanvasDimensions }
        : undefined,
      safeAreaPct: tpl.safeAreaPct ?? 5,
    },
    aspectRatios: [...tpl.supportedAspectRatios],
    layers,
    groups,
    keyframes,
    animation: {
      variantCount: tpl.allowedAnimationVariants.length,
      defaultVariantId: tpl.allowedAnimationVariants[0]?.id,
      techniques,
    },
    easing: {
      presetsUsed: easings,
    },
    timing: {
      totalDurationSec: tpl.duration,
      fps: tpl.fps || 30,
      canAdjustDuration: !tpl.adminLockedFields?.duration,
    },
    editableFields: JSON.parse(JSON.stringify(tpl.userEditableFields)),
    textSlots: derivedSlots.textSlots,
    imageSlots: derivedSlots.imageSlots,
    editableProperties: derivedSlots.editableProperties,
    displayModeConfig: derivedSlots.displayModeConfig,
    batchGovernance: derivedSlots.batchGovernance,
    lockedProperties: { ...tpl.adminLockedFields },
    assets,
    fonts,
    preview: {
      seed: tpl.previewSeed ?? 1,
    },
    compatibility: {
      minSchemaVersion: '2.0.0',
      sourceModule: 'motion_title',
      supportedModules: ['motion_title', 'super_editor', 'video_editor'],
      featuresUsed: features,
    },
    legacySnapshot: {
      motionTitle: JSON.parse(JSON.stringify(tpl)) as MotionTitleTemplate,
    },
  };
}

export function universalToMotionTitle(u: UniversalMotionTemplate): MotionTitleTemplate {
  const base = u.legacySnapshot?.motionTitle;
  const layers: MotionTitleLayer[] = u.layers.map(universalLayerToMotionTitleLayer);

  const rawCategory = String(u.metadata.category || 'lower_thirds');
  const validCategories: MotionTitleCategory[] = [
    'documentary',
    'drama',
    'advertising',
    'romantic',
    'experimental',
    'editorial',
    'retro',
    'industrial',
    'lower_thirds',
    'title_sequences',
    'opening',
    'ending',
    'infographics_data',
    'quote_statement',
    'transitions_section',
    'callouts_labels',
  ];
  const category: MotionTitleCategory = validCategories.includes(
    rawCategory as MotionTitleCategory
  )
    ? (rawCategory as MotionTitleCategory)
    : 'title_sequences';

  const statusMap: Record<string, MotionTitleStatus> = {
    active: 'published',
    published: 'published',
    approved: 'approved',
    testing: 'testing',
    in_review: 'in_review',
    draft: 'draft',
    disabled: 'archived',
    archived: 'archived',
  };

  return {
    ...(base ? (JSON.parse(JSON.stringify(base)) as MotionTitleTemplate) : {}),
    id: u.metadata.id,
    name: u.metadata.name,
    category,
    subCategory: (u.metadata.subCategory || base?.subCategory || 'Kinetic Typography') as MotionTitleSubCategory,
    description: u.metadata.description || '',
    designConcept: u.metadata.designConcept || u.metadata.description || 'Universal Motion Composition',
    templateDomain: u.metadata.templateDomain ?? base?.templateDomain,
    rhythmPreset: u.metadata.rhythmPreset ?? base?.rhythmPreset,
    fontPairing: u.metadata.fontPairing ?? base?.fontPairing,
    allowCustomAspectRatio: u.metadata.allowCustomAspectRatio ?? base?.allowCustomAspectRatio,
    allowBackgroundChange: u.metadata.allowBackgroundChange ?? base?.allowBackgroundChange,
    designLanguage: u.metadata.designLanguage ?? base?.designLanguage ?? 'Editorial',
    layoutType: u.metadata.layoutType ?? base?.layoutType ?? 'Centered',
    qualityTier: u.metadata.qualityTier ?? base?.qualityTier ?? 'Professional',
    entryDirection: u.metadata.entryDirection ?? base?.entryDirection ?? 'left',
    exitDirection: u.metadata.exitDirection ?? base?.exitDirection ?? 'right',
    isFavorite: u.metadata.isFavorite ?? base?.isFavorite,
    previewSeed: u.preview.seed ?? base?.previewSeed ?? 1,
    canvasDimensions: JSON.parse(
      JSON.stringify(u.canvas.dimensions || base?.canvasDimensions || DEFAULT_DIMENSIONS)
    ),
    customCanvasDimensions: u.canvas.customDimensions ?? base?.customCanvasDimensions,
    supportedAspectRatios:
      u.canvas.supportedAspectRatios.length > 0
        ? [...u.canvas.supportedAspectRatios]
        : ['16:9', '9:16', '1:1', 'custom'],
    safeAreaPct: u.canvas.safeAreaPct ?? 5,
    duration: Math.max(0.5, u.composition.durationSec || 4),
    fps: u.composition.fps || 30,
    background: JSON.parse(JSON.stringify(u.composition.background)),
    layers,
    userEditableFields: JSON.parse(JSON.stringify(u.editableFields || [])),
    adminLockedFields: {
      ...makeLockProfile(),
      ...(u.lockedProperties || {}),
    },
    allowedAnimationVariants:
      u.composition.allowedAnimationVariants.length > 0
        ? JSON.parse(JSON.stringify(u.composition.allowedAnimationVariants))
        : JSON.parse(JSON.stringify(DEFAULT_ANIMATION_VARIANTS)),
    textSlots: Array.isArray(u.textSlots) ? JSON.parse(JSON.stringify(u.textSlots)) : base?.textSlots,
    imageSlots: Array.isArray(u.imageSlots) ? JSON.parse(JSON.stringify(u.imageSlots)) : base?.imageSlots,
    editableProperties: u.editableProperties
      ? { ...u.editableProperties }
      : base?.editableProperties,
    displayModeConfig: u.displayModeConfig
      ? { ...u.displayModeConfig, allowedModes: [...u.displayModeConfig.allowedModes] }
      : base?.displayModeConfig,
    batchGovernance: u.batchGovernance
      ? { ...u.batchGovernance }
      : base?.batchGovernance,
    isBuiltIn: u.metadata.isBuiltIn ?? base?.isBuiltIn,
    version: Math.max(1, u.metadata.version || 1),
    status: statusMap[String(u.metadata.status)] ?? 'published',
    createdAt: u.metadata.createdAt || new Date().toISOString(),
    updatedAt: u.metadata.updatedAt || new Date().toISOString(),
  };
}

function mapGraphicMotionStyleToTechnique(
  style: MotionTemplateDefinition['graphics'][number]['motionStyle']
): MotionLayerAnimation['technique'] {
  switch (style) {
    case 'scale_reveal':
      return 'scale_overshoot';
    case 'rotate_slow':
      return 'rotation_reveal';
    case 'sweep':
      return 'light_sweep';
    case 'pulse':
      return 'geometric_assembly';
    default:
      return 'directional_motion';
  }
}

export function motionGraphicToUniversal(tpl: MotionTemplateDefinition): UniversalMotionTemplate {
  const bg = tpl.sceneConfig.background;
  const dur = Math.max(2, tpl.durationSec || 12);

  // Convert graphics primitives + textFields + logo slot into interactive visual layers!
  const graphicLayers: UniversalLayerRecord[] = tpl.graphics.map((g, idx) => {
    const enter = Math.max(0, Math.min(dur - 0.6, g.enterTimeSec ?? 0.2));
    const exitAt = g.exitTimeSec !== undefined ? Math.min(dur, g.exitTimeSec) : dur;
    const outDur = 0.45;
    const inDur = 0.55;
    const holdDur = Math.max(0.2, exitAt - enter - inDur - outDur);
    const layerType =
      g.kind === 'line'
        ? 'line'
        : g.kind === 'ring'
          ? 'circle'
          : g.kind === 'dot_grid' || g.kind === 'corner_ticks'
            ? 'decorative'
            : 'rect';

    return {
      id: g.id || `mg_gfx_${idx + 1}`,
      name: `Graphic · ${g.kind}`,
      type: layerType,
      zIndex: idx + 1,
      visible: true,
      locked: false,
      properties: {
        position: { x: g.xPercent, y: g.yPercent },
        size: { width: Math.max(2, g.widthPercent), height: Math.max(1, g.heightPercent) },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: g.rotationDeg || 0,
        style: {
          fill: layerType === 'circle' || g.kind === 'corner_ticks' ? 'transparent' : g.color,
          strokeColor: g.color,
          strokeWidth: layerType === 'circle' || g.kind === 'corner_ticks' ? 3 : 0,
          opacity: g.opacity ?? 0.85,
          borderRadius: g.kind === 'badge_bar' ? 99 : g.kind === 'rect' ? 8 : 0,
          shapePreset: g.kind === 'corner_ticks' ? 'corner_brackets' : g.kind === 'dot_grid' ? 'grid_dots' : undefined,
        },
      },
      animation: {
        delaySec: enter,
        inDuration: inDur,
        holdDuration: holdDur,
        autoHold: g.exitTimeSec === undefined,
        outLeadSec: g.exitTimeSec !== undefined ? Math.max(0, dur - g.exitTimeSec) : 0,
        outDuration: outDur,
        inEasing: 'easeOut',
        outEasing: 'easeInOut',
        technique: mapGraphicMotionStyleToTechnique(g.motionStyle),
        fromOpacity: 0,
        toOpacity: 0,
        fromScaleX: g.motionStyle === 'scale_reveal' ? 0.65 : 1,
        fromScaleY: g.motionStyle === 'scale_reveal' ? 0.65 : 1,
        fromX: g.motionStyle === 'slide_in' ? -8 : 0,
        holdMotion: g.motionStyle === 'pulse' ? 'pulse' : g.motionStyle === 'rotate_slow' ? 'orbit' : 'none',
      },
    };
  });

  const textLayers: UniversalLayerRecord[] = tpl.textFields.map((tf, idx) => {
    const yDefault =
      tf.role === 'eyebrow'
        ? 14
        : tf.role === 'headline'
          ? 24
          : tf.role === 'subtitle'
            ? 80
            : tf.role === 'cta'
              ? 89
              : 18 + idx * 8;
    const baseSize = Math.round(44 * (tf.fontSizeScale ?? (tf.role === 'headline' ? 1.25 : 0.72)));
    return {
      id: `mg_txt_${tf.id}`,
      name: tf.label || tf.role,
      type: 'text',
      zIndex: 40 + idx,
      visible: true,
      locked: Boolean(tf.locked),
      editableFieldKey: tf.id,
      properties: {
        position: { x: 50, y: yDefault },
        size: { width: 84, height: tf.role === 'headline' ? 14 : 9 },
        anchorPoint: { x: 0.5, y: 0.5 },
        rotation: 0,
        style: {
          fill: tf.color || bg.textColor || '#F5F5F7',
          opacity: 1,
        },
        textStyle: {
          text: tf.defaultValue,
          fieldKey: tf.id,
          fontFamily: tf.fontFamily || 'Be Vietnam Pro',
          fontWeight: tf.fontWeight || '700',
          fontSize: baseSize,
          lineHeight: 1.15,
          letterSpacingPx: tf.role === 'eyebrow' ? 3 : 0,
          textAlign: 'center',
          verticalAlign: 'middle',
          autoWrap: true,
          autoFit: true,
          maxChars: tf.maxLength,
          staggerMode: tf.role === 'headline' ? 'word' : 'none',
          staggerStepSec: 0.06,
          staggerOffsetY: 3,
          staggerOpacityFrom: 0,
        },
      },
      animation: {
        delaySec: 0.25 + idx * 0.14,
        inDuration: 0.55,
        holdDuration: Math.max(0.5, dur - 1.4 - idx * 0.14),
        autoHold: true,
        outDuration: 0.45,
        inEasing: 'easeOut',
        outEasing: 'easeIn',
        technique: 'stagger',
        fromY: 4,
        fromOpacity: 0,
        toOpacity: 0,
      },
    };
  });

  const logoLayers: UniversalLayerRecord[] = tpl.logo.enabled
    ? [
        {
          id: 'mg_logo',
          name: 'Brand Logo',
          type: 'logo',
          zIndex: 60,
          visible: true,
          locked: !tpl.logo.allowedForUser,
          editableFieldKey: 'brand_logo',
          properties: {
            position:
              tpl.logo.position === 'top_left'
                ? { x: 14, y: 10 }
                : tpl.logo.position === 'bottom_left'
                  ? { x: 14, y: 90 }
                  : tpl.logo.position === 'bottom_right'
                    ? { x: 86, y: 90 }
                    : tpl.logo.position === 'center_outro'
                      ? { x: 50, y: 50 }
                      : { x: 86, y: 10 },
            size: { width: Math.max(8, tpl.logo.scale), height: Math.max(6, tpl.logo.scale * 0.7) },
            anchorPoint: { x: 0.5, y: 0.5 },
            rotation: 0,
            style: {
              fill: bg.accentColor,
              opacity: tpl.logo.opacity ?? 0.9,
              imageFit: 'contain',
              imageFieldKey: 'brand_logo',
            },
          },
          animation: {
            delaySec: tpl.logo.position === 'center_outro' ? Math.max(0.5, dur - 2.6) : 0.2,
            inDuration: 0.5,
            holdDuration: Math.max(0.5, dur - 1.2),
            autoHold: tpl.logo.position !== 'center_outro',
            outDuration: 0.4,
            inEasing: 'easeOut',
            outEasing: 'easeIn',
            technique: 'scale_overshoot',
            fromScaleX: 0.8,
            fromScaleY: 0.8,
            fromOpacity: 0,
            toOpacity: 0,
          },
        },
      ]
    : [];

  const layers = [...graphicLayers, ...textLayers, ...logoLayers];
  const editableFields: MotionEditableField[] = [
    ...tpl.textFields.map((tf) => ({
      key: tf.id,
      label: tf.label,
      type: 'text' as const,
      layerId: `mg_txt_${tf.id}`,
      maxLength: tf.maxLength,
      placeholder: tf.placeholder,
      defaultValue: tf.defaultValue,
    })),
    ...(tpl.logo.enabled && tpl.logo.allowedForUser
      ? [
          {
            key: 'brand_logo',
            label: 'Logo thương hiệu',
            type: 'logo' as const,
            layerId: 'mg_logo',
            defaultValue: '',
          },
        ]
      : []),
    {
      key: 'accent_color',
      label: 'Màu nhấn thương hiệu',
      type: 'color',
      defaultValue: bg.accentColor || '#D4A359',
    },
  ];

  const { features, fonts, techniques, easings } = collectFeaturesAndFonts(layers, {
    is3D: tpl.sceneConfig.renderEngine === '3d' || tpl.sceneConfig.renderEngine === 'hybrid',
    hasPhotos: tpl.photoSlots.maxCount > 0,
    hasAudio: tpl.audio.enabled,
  });

  const supported: MotionTitleAspectRatio[] =
    tpl.supportedAspectRatios.length > 0 ? [...tpl.supportedAspectRatios] : ['9:16', '16:9', '1:1'];
  const derivedSlots = deriveMotionGraphicSlots(tpl);

  return {
    schemaVersion: UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
    kind: 'motion_graphic',
    assetType: 'motion_graphic',
    metadata: {
      id: tpl.id,
      code: tpl.code,
      name: tpl.name,
      category: tpl.group,
      subCategory: tpl.sceneConfig.archetype,
      description: tpl.description,
      designConcept: tpl.description,
      designLanguage: tpl.group === '3d_motion' ? 'Technology' : 'Modern Typography',
      layoutType: tpl.defaultAspectRatio === '9:16' ? 'Vertical' : 'Horizontal',
      qualityTier: tpl.sceneConfig.renderEngine === '3d' ? 'Signature' : 'Professional',
      tags: [tpl.group, tpl.sceneConfig.renderEngine, tpl.sceneConfig.archetype],
      author: tpl.updatedBy || 'Thiện Linh Studio',
      status: tpl.status,
      enabled: tpl.enabled,
      version: tpl.version,
      isBuiltIn: tpl.isSystemCatalog,
      createdAt: new Date(tpl.createdAt || Date.now()).toISOString(),
      updatedAt: new Date(tpl.updatedAt || Date.now()).toISOString(),
    },
    composition: {
      durationSec: dur,
      minDurationSec: 4,
      maxDurationSec: 60,
      fps: tpl.fps || 30,
      background: {
        mode: bg.style === 'solid' ? 'solid' : bg.style === 'radial_glow' ? 'radial_gradient' : 'linear_gradient',
        color: bg.primaryColor,
        secondaryColor: bg.secondaryColor,
        angleDeg: 135,
        gridOverlayOpacity: bg.subtleGrid ? 0.12 : 0,
      },
      allowedAnimationVariants: JSON.parse(JSON.stringify(DEFAULT_ANIMATION_VARIANTS)),
      sceneConfig: JSON.parse(JSON.stringify(tpl.sceneConfig)),
      photoSlots: JSON.parse(JSON.stringify(tpl.photoSlots)),
      logoConfig: JSON.parse(JSON.stringify(tpl.logo)),
      audioConfig: JSON.parse(JSON.stringify(tpl.audio)),
    },
    canvas: {
      defaultAspectRatio: tpl.defaultAspectRatio,
      supportedAspectRatios: supported,
      dimensions: JSON.parse(JSON.stringify(DEFAULT_DIMENSIONS)),
      safeAreaPct: 5,
    },
    aspectRatios: supported,
    layers,
    groups: collectGroupsFromLayers(layers),
    keyframes: [],
    animation: {
      variantCount: DEFAULT_ANIMATION_VARIANTS.length,
      defaultVariantId: DEFAULT_ANIMATION_VARIANTS[0].id,
      techniques,
    },
    easing: {
      presetsUsed: easings,
    },
    timing: {
      totalDurationSec: dur,
      fps: tpl.fps || 30,
      canAdjustDuration: true,
    },
    editableFields,
    textSlots: derivedSlots.textSlots,
    imageSlots: derivedSlots.imageSlots,
    editableProperties: derivedSlots.editableProperties,
    displayModeConfig: derivedSlots.displayModeConfig,
    batchGovernance: derivedSlots.batchGovernance,
    lockedProperties: makeLockProfile({
      fontFamily: false,
      colors: false,
      position: false,
      size: false,
      animation: false,
      duration: false,
      background: false,
    }),
    assets: collectAssetsFromLayersAndFields(layers, editableFields),
    fonts,
    preview: {
      seed: tpl.sortOrder || 1,
      thumbnailDataUrl: tpl.thumbnailDataUrl,
    },
    compatibility: {
      minSchemaVersion: '2.0.0',
      sourceModule: 'motion_graphic',
      supportedModules: ['motion_graphic', 'super_editor', 'video_editor'],
      featuresUsed: features,
    },
    legacySnapshot: {
      motionGraphic: normalizeMotionTemplate(tpl),
    },
  };
}

export function universalToMotionGraphic(u: UniversalMotionTemplate): MotionTemplateDefinition {
  const base = u.legacySnapshot?.motionGraphic;
  const textFields = u.layers
    .filter((l) => l.type === 'text')
    .map((l, idx) => {
      const legacyTf = base?.textFields.find(
        (tf) => `mg_txt_${tf.id}` === l.id || tf.id === l.properties.textStyle?.fieldKey
      );
      const role =
        legacyTf?.role ??
        (idx === 0 ? 'headline' : idx === 1 ? 'subtitle' : 'cta');
      return {
        id: l.properties.textStyle?.fieldKey || legacyTf?.id || l.id.replace(/^mg_txt_/, ''),
        label: l.name,
        placeholder: legacyTf?.placeholder || l.name,
        defaultValue: l.properties.textStyle?.text ?? legacyTf?.defaultValue ?? '',
        locked: l.locked,
        required: legacyTf?.required,
        maxLength: l.properties.textStyle?.maxChars ?? legacyTf?.maxLength ?? 60,
        role,
        fontFamily: l.properties.textStyle?.fontFamily || 'Be Vietnam Pro',
        color: l.properties.style.fill || '#F5F5F7',
        fontSizeScale: Number(
          ((l.properties.textStyle?.fontSize || 44) / 44).toFixed(2)
        ),
        fontWeight: (l.properties.textStyle?.fontWeight === '900'
          ? '800'
          : l.properties.textStyle?.fontWeight || '700') as '400' | '500' | '600' | '700' | '800',
      };
    });

  const graphics = u.layers
    .filter((l) => l.type !== 'text' && l.type !== 'logo' && l.type !== 'image' && l.type !== 'group')
    .map((l) => ({
      id: l.id,
      kind: (l.type === 'line'
        ? 'line'
        : l.type === 'circle'
          ? 'ring'
          : l.properties.style.shapePreset === 'corner_brackets'
            ? 'corner_ticks'
            : l.properties.style.shapePreset === 'grid_dots'
              ? 'dot_grid'
              : 'rect') as MotionTemplateDefinition['graphics'][number]['kind'],
      xPercent: l.properties.position.x,
      yPercent: l.properties.position.y,
      widthPercent: l.properties.size.width,
      heightPercent: l.properties.size.height,
      rotationDeg: l.properties.rotation,
      color: l.properties.style.strokeColor || l.properties.style.fill || '#D4A359',
      opacity: l.properties.style.opacity ?? 0.85,
      enterTimeSec: l.animation.delaySec,
      exitTimeSec: l.animation.autoHold
        ? undefined
        : Math.min(
            u.composition.durationSec,
            l.animation.delaySec + l.animation.inDuration + l.animation.holdDuration + l.animation.outDuration
          ),
      motionStyle: (l.animation.technique === 'scale_overshoot'
        ? 'scale_reveal'
        : l.animation.technique === 'rotation_reveal'
          ? 'rotate_slow'
          : l.animation.technique === 'light_sweep'
            ? 'sweep'
            : 'slide_in') as MotionTemplateDefinition['graphics'][number]['motionStyle'],
    }));

  const statusMap: Record<string, MotionGraphicStatus> = {
    active: 'active',
    published: 'active',
    approved: 'active',
    testing: 'testing',
    in_review: 'testing',
    draft: 'draft',
    disabled: 'disabled',
    archived: 'disabled',
  };

  return normalizeMotionTemplate({
    ...(base ? (JSON.parse(JSON.stringify(base)) as MotionTemplateDefinition) : {}),
    id: u.metadata.id,
    code: u.metadata.code || base?.code || u.metadata.id.slice(0, 8).toUpperCase(),
    name: u.metadata.name,
    group:
      u.metadata.category === 'carousel' ||
      u.metadata.category === 'motion_graphics' ||
      u.metadata.category === '3d_motion' ||
      u.metadata.category === 'mixed_presentation'
        ? u.metadata.category
        : base?.group ?? 'motion_graphics',
    description: u.metadata.description,
    status: statusMap[String(u.metadata.status)] ?? 'active',
    enabled: u.metadata.enabled ?? true,
    version: Math.max(1, u.metadata.version || 1),
    durationSec: Math.max(4, u.composition.durationSec || 12),
    fps: u.composition.fps === 24 || u.composition.fps === 60 ? u.composition.fps : 30,
    defaultAspectRatio:
      u.canvas.defaultAspectRatio === '9:16' ||
      u.canvas.defaultAspectRatio === '1:1' ||
      u.canvas.defaultAspectRatio === '16:9'
        ? u.canvas.defaultAspectRatio
        : '16:9',
    supportedAspectRatios: (() => {
      const filtered = u.canvas.supportedAspectRatios.filter(
        (r): r is '16:9' | '9:16' | '1:1' => r === '16:9' || r === '9:16' || r === '1:1'
      );
      return filtered.length > 0 ? filtered : ['16:9', '9:16', '1:1'];
    })(),
    photoSlots: u.composition.photoSlots ?? base?.photoSlots ?? {
      minCount: 1,
      maxCount: 8,
      recommendedCount: 4,
      aspectHint: 'Ảnh 1080p',
    },
    textFields: textFields.length > 0 ? textFields : base?.textFields ?? [],
    graphics: graphics.length > 0 ? graphics : base?.graphics ?? [],
    sceneConfig: u.composition.sceneConfig ?? base?.sceneConfig,
    logo: u.composition.logoConfig ?? base?.logo,
    audio: u.composition.audioConfig ?? base?.audio,
    thumbnailDataUrl: u.preview.thumbnailDataUrl ?? base?.thumbnailDataUrl,
    textSlots: Array.isArray(u.textSlots) ? JSON.parse(JSON.stringify(u.textSlots)) : base?.textSlots,
    imageSlots: Array.isArray(u.imageSlots) ? JSON.parse(JSON.stringify(u.imageSlots)) : base?.imageSlots,
    editableProperties: u.editableProperties
      ? { ...u.editableProperties }
      : base?.editableProperties,
    displayModeConfig: u.displayModeConfig
      ? { ...u.displayModeConfig, allowedModes: [...u.displayModeConfig.allowedModes] }
      : base?.displayModeConfig,
    batchGovernance: u.batchGovernance
      ? { ...u.batchGovernance }
      : base?.batchGovernance,
    updatedAt: Date.now(),
  });
}
