import { syncTemplateMetadataWithComponents } from '../template-studio/rhythmEngine';
import {
  AdjustmentClip,
  AudioClip,
  ExtendedTrackKind,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import {
  ClipPermissionLevel,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_TEMPLATE_TRACKS,
  TemplateComponent,
  TemplateTrackDefinition,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
  resolveComponentPermission,
} from '../types/template';
import {
  generateId,
  getProjectDuration,
  getResolutionForAspectRatio,
  roundTime,
} from '../utils/timecode';

function resolveBrandAssetIdFromMediaId(mediaId?: string): string | undefined {
  if (!mediaId) return undefined;
  return mediaId.startsWith('ba_') ? mediaId.slice(3) : undefined;
}

function isPrimaryIntroOutroClip(clip: TimelineClip): boolean {
  if (clip.type !== 'video') return false;
  return (
    (clip.id.startsWith('intro_') && clip.id.endsWith('_intro_bg')) ||
    (clip.id.startsWith('outro_') && clip.id.endsWith('_outro_bg')) ||
    clip.id.startsWith('intro_media_') ||
    clip.id.startsWith('outro_media_')
  );
}

function isSyntheticIntroOutroSubClip(clip: TimelineClip): boolean {
  return (
    clip.id.endsWith('_intro_logo') ||
    clip.id.endsWith('_intro_brand_txt') ||
    clip.id.endsWith('_intro_sub') ||
    clip.id.endsWith('_intro_ptxt') ||
    clip.id.startsWith('intro_ptxt_') ||
    clip.id.endsWith('_outro_logo') ||
    clip.id.endsWith('_outro_txt')
  );
}

function resolveUpdatedPermission(
  origComp: TemplateComponent | undefined,
  clip: TimelineClip,
  kind: TemplateComponent['kind']
): {
  permission: ClipPermissionLevel;
  locked: boolean;
  replaceable: boolean;
} {
  const clipLocked = Boolean(clip.locked);

  if (origComp) {
    const origPerm = resolveComponentPermission(origComp);
    const origWasLocked = origPerm === 'locked' || origPerm === 'admin_only';
    if (clipLocked === origWasLocked) {
      return {
        permission: origPerm,
        locked: origWasLocked,
        replaceable: origComp.replaceable,
      };
    }
    if (clipLocked) {
      return {
        permission: 'locked',
        locked: true,
        replaceable: false,
      };
    }
    const unlockedPerm: ClipPermissionLevel =
      kind === 'video_slot' || kind === 'image_slot'
        ? 'replaceable'
        : kind === 'overlay'
        ? 'optional'
        : 'editable';
    return {
      permission: unlockedPerm,
      locked: false,
      replaceable: unlockedPerm === 'replaceable' || (unlockedPerm === 'editable' && kind === 'text'),
    };
  }

  if (clipLocked) {
    return {
      permission: 'locked',
      locked: true,
      replaceable: false,
    };
  }

  const defaultPerm: ClipPermissionLevel =
    kind === 'video_slot' || kind === 'image_slot'
      ? 'replaceable'
      : kind === 'overlay'
      ? 'optional'
      : 'editable';

  return {
    permission: defaultPerm,
    locked: false,
    replaceable: defaultPerm === 'replaceable' || (defaultPerm === 'editable' && kind === 'text'),
  };
}

function mapTrackKind(
  track: ProjectState['tracks'][number],
  origTrack?: TemplateTrackDefinition
): ExtendedTrackKind {
  if (track.kind) return track.kind;
  if (origTrack?.kind) return origTrack.kind;
  if (track.id === 'track_sound') return 'audio';
  if (track.id === 'track_audio') return 'music';
  if (track.type === 'adjustment') return 'effects';
  return track.type;
}

export function findProjectClipIdForComponent(
  clips: TimelineClip[],
  compId: string
): string | null {
  const exactOrTagged =
    clips.find(
      (c) =>
        (c.templateComponentId === compId || c.templateSlotId === compId) &&
        !isSyntheticIntroOutroSubClip(c) &&
        !c.id.startsWith('slot_phtxt_')
    ) ??
    clips.find((c) => c.id === compId) ??
    clips.find((c) => c.templateComponentId === compId || c.templateSlotId === compId);
  return exactOrTagged?.id ?? null;
}

export function syncProjectToTemplate(
  project: ProjectState,
  baseTemplate: VideoTemplateDefinition
): VideoTemplateDefinition {
  const normalizedBase = normalizeTemplateDefinition(baseTemplate);
  const origCompMap = new Map(normalizedBase.components.map((c) => [c.id, c]));
  const mediaById = new Map(project.media.map((m) => [m.id, m]));

  const primaryIntroOutroCompIds = new Set<string>();
  for (const clip of project.clips) {
    if (clip.templateComponentId && isPrimaryIntroOutroClip(clip)) {
      primaryIntroOutroCompIds.add(clip.templateComponentId);
    }
  }

  const sortedClips = [...project.clips].sort((a, b) => a.startTime - b.startTime);
  const usedCompIds = new Set<string>();
  const components: TemplateComponent[] = [];
  let maxSlotOrder = normalizedBase.components.reduce(
    (max, c) => Math.max(max, c.slotOrder ?? 0),
    0
  );

  for (const clip of sortedClips) {
    if (clip.id.startsWith('slot_phtxt_')) {
      continue;
    }
    if (
      clip.templateComponentId &&
      primaryIntroOutroCompIds.has(clip.templateComponentId) &&
      isSyntheticIntroOutroSubClip(clip)
    ) {
      continue;
    }

    const origKey = clip.templateComponentId ?? clip.templateSlotId;
    const origComp = origKey ? origCompMap.get(origKey) : undefined;
    const isFirstForOrig = Boolean(origComp && !usedCompIds.has(origComp.id));
    const compId = isFirstForOrig && origComp
      ? origComp.id
      : !usedCompIds.has(clip.id)
      ? clip.id
      : generateId('comp');
    usedCompIds.add(compId);

    const matchedOrig = isFirstForOrig ? origComp : undefined;

    if (clip.type === 'video') {
      const vc = clip as VideoClip;
      const asset = vc.mediaId ? mediaById.get(vc.mediaId) : undefined;
      const lower = vc.name.toLowerCase();
      const inferredKind: TemplateComponent['kind'] = matchedOrig?.kind
        ? matchedOrig.kind
        : vc.id.startsWith('intro_') || lower.includes('intro')
        ? 'intro'
        : vc.id.startsWith('outro_') || lower.includes('outro')
        ? 'outro'
        : asset?.type === 'image'
        ? 'image_slot'
        : 'video_slot';

      const permState = resolveUpdatedPermission(matchedOrig, vc, inferredKind);
      const brandAssetId =
        resolveBrandAssetIdFromMediaId(vc.mediaId) ??
        (vc.mediaId && vc.mediaId === matchedOrig?.mediaAssetId ? matchedOrig.brandAssetId : undefined);
      const nextSlotOrder =
        matchedOrig?.slotOrder ??
        (inferredKind === 'video_slot' || inferredKind === 'image_slot'
          ? ++maxSlotOrder
          : undefined);

      components.push({
        ...(matchedOrig ?? {}),
        id: compId,
        kind: inferredKind,
        name: vc.name,
        startTime: vc.startTime,
        duration: vc.duration,
        trackId: vc.trackId || matchedOrig?.trackId || 'track_video',
        layerOrder: matchedOrig?.layerOrder ?? 1,
        transitionIn: vc.transitionIn ?? matchedOrig?.transitionIn ?? 'dissolve',
        transitionDuration: vc.transitionDuration ?? matchedOrig?.transitionDuration ?? 0.4,
        transitionOut: vc.transitionOut,
        transitionOutDuration: vc.transitionOutDuration,
        fadeIn: vc.fadeIn ?? 0,
        fadeOut: vc.fadeOut ?? 0,
        locked: permState.locked,
        replaceable: permState.replaceable,
        permission: permState.permission,
        slotOrder: nextSlotOrder,
        fit: vc.fit ?? matchedOrig?.fit ?? 'cover',
        backgroundColor: vc.backgroundColor,
        mediaAssetId: vc.mediaId,
        brandAssetId,
        inPoint: vc.inPoint,
        outPoint: vc.outPoint,
        speed: vc.speed ?? 1,
        crop: vc.crop,
        transform: {
          x: vc.x ?? 50,
          y: vc.y ?? 50,
          widthPercent: vc.widthPercent ?? 100,
          heightPercent: vc.heightPercent ?? 100,
          rotation: vc.rotation ?? 0,
          opacity: vc.opacity ?? 1,
        },
        colorAdjustments: vc.colorAdjustments,
        lut: vc.lut,
        effect: vc.effectConfig,
        allowOriginalAudio:
          matchedOrig?.allowOriginalAudio ?? (!vc.muted && vc.volume > 0.01),
      });
      continue;
    }

    if (clip.type === 'text') {
      const tc = clip as TextClip;
      const permState = resolveUpdatedPermission(matchedOrig, tc, 'text');
      components.push({
        ...(matchedOrig ?? {}),
        id: compId,
        kind: 'text',
        name: tc.name,
        startTime: tc.startTime,
        duration: tc.duration,
        trackId: tc.trackId || matchedOrig?.trackId || 'track_text',
        layerOrder: matchedOrig?.layerOrder ?? 3,
        transitionIn: tc.transitionIn ?? matchedOrig?.transitionIn ?? 'none',
        transitionDuration: tc.transitionDuration ?? matchedOrig?.transitionDuration ?? 0,
        transitionOut: tc.transitionOut,
        transitionOutDuration: tc.transitionOutDuration,
        fadeIn: tc.fadeIn ?? 0,
        fadeOut: tc.fadeOut ?? 0,
        locked: permState.locked,
        replaceable: permState.replaceable,
        permission: permState.permission,
        editableRules:
          matchedOrig?.editableRules ??
          (permState.permission === 'editable'
            ? {
                allowTextEdit: true,
                allowTransform: true,
                allowColorChange: true,
                maxTextLength: 140,
              }
            : undefined),
        effect: tc.effectConfig,
        transform: {
          x: tc.x,
          y: tc.y,
          widthPercent: matchedOrig?.transform?.widthPercent ?? 100,
          heightPercent: matchedOrig?.transform?.heightPercent ?? 100,
          rotation: tc.rotation ?? 0,
          opacity: tc.opacity ?? 1,
        },
        textConfig: {
          text: tc.text,
          fontFamily: tc.fontFamily,
          fontSize: tc.fontSize,
          fontWeight: tc.fontWeight,
          color: tc.color,
          backgroundColor: tc.backgroundColor,
          backgroundOpacity: tc.backgroundOpacity,
          textAlign: tc.textAlign,
          x: tc.x,
          y: tc.y,
          maxWidthPercent: tc.maxWidthPercent,
          opacity: tc.opacity,
          rotation: tc.rotation,
          strokes: tc.strokes?.map((s) => ({ ...s })),
          textShadow: tc.textShadow ? { ...tc.textShadow } : undefined,
          lowerThird: tc.lowerThird,
          textRole: tc.textRole,
          titleAnimation: tc.titleAnimation ? { ...tc.titleAnimation } : undefined,
        },
      });
      continue;
    }

    if (clip.type === 'overlay') {
      const oc = clip as OverlayClip;
      const permState = resolveUpdatedPermission(matchedOrig, oc, 'overlay');
      const brandAssetId =
        resolveBrandAssetIdFromMediaId(oc.mediaId) ??
        (oc.mediaId && oc.mediaId === matchedOrig?.mediaAssetId ? matchedOrig.brandAssetId : undefined);
      const isLogoTrack = oc.trackId === 'track_overlay';
      components.push({
        ...(matchedOrig ?? {}),
        id: compId,
        kind: 'overlay',
        name: oc.name,
        startTime: oc.startTime,
        duration: oc.duration,
        trackId: oc.trackId || matchedOrig?.trackId || 'track_overlay',
        layerOrder: matchedOrig?.layerOrder ?? (isLogoTrack ? 3 : 2),
        transitionIn: oc.transitionIn ?? matchedOrig?.transitionIn ?? 'none',
        transitionDuration: oc.transitionDuration ?? matchedOrig?.transitionDuration ?? 0,
        transitionOut: oc.transitionOut,
        transitionOutDuration: oc.transitionOutDuration,
        fadeIn: oc.fadeIn ?? 0,
        fadeOut: oc.fadeOut ?? 0,
        locked: permState.locked,
        replaceable: permState.replaceable,
        permission: permState.permission,
        mediaAssetId: oc.mediaId,
        brandAssetId,
        crop: oc.crop,
        colorAdjustments: oc.colorAdjustments,
        lut: oc.lut,
        effect: oc.effectConfig,
        transform: {
          x: oc.x,
          y: oc.y,
          widthPercent: oc.widthPercent ?? oc.scale,
          heightPercent: oc.heightPercent ?? 100,
          rotation: oc.rotation ?? 0,
          opacity: oc.opacity,
        },
        overlayConfig: {
          mediaId: oc.mediaId,
          brandAssetId,
          isBrandLogo:
            matchedOrig?.overlayConfig?.isBrandLogo ??
            (isLogoTrack && (!oc.mediaId || oc.mediaId.startsWith('brand_logo'))),
          x: oc.x,
          y: oc.y,
          scale: oc.scale,
          opacity: oc.opacity,
          rotation: oc.rotation,
        },
      });
      continue;
    }

    if (clip.type === 'audio') {
      const ac = clip as AudioClip;
      const permState = resolveUpdatedPermission(matchedOrig, ac, 'audio');
      const brandAssetId =
        resolveBrandAssetIdFromMediaId(ac.mediaId) ??
        (ac.mediaId && ac.mediaId === matchedOrig?.audioConfig?.mediaId
          ? matchedOrig.brandAssetId
          : undefined);
      const resolvedTrack =
        ac.trackId === 'track_sound' ? 'track_sound' : 'track_audio';
      const isAmbientPreset = Boolean(
        matchedOrig?.audioConfig?.useAmbientPreset &&
          (!ac.mediaId || ac.mediaId.startsWith('tpl_ambient_'))
      );

      components.push({
        ...(matchedOrig ?? {}),
        id: compId,
        kind: 'audio',
        name: ac.name,
        startTime: ac.startTime,
        duration: ac.duration,
        trackId: resolvedTrack,
        layerOrder: matchedOrig?.layerOrder ?? 0,
        transitionIn: matchedOrig?.transitionIn ?? 'none',
        transitionDuration: matchedOrig?.transitionDuration ?? 0,
        fadeIn: ac.fadeIn ?? 0,
        fadeOut: ac.fadeOut ?? 0,
        locked: permState.locked,
        replaceable: permState.replaceable,
        permission: permState.permission,
        inPoint: ac.inPoint,
        outPoint: ac.outPoint,
        brandAssetId,
        audioConfig: {
          ...(matchedOrig?.audioConfig ?? {}),
          mediaId: isAmbientPreset ? undefined : ac.mediaId,
          brandAssetId,
          useAmbientPreset: isAmbientPreset,
          volume: ac.volume,
          gain: ac.gain ?? 1,
          muted: ac.muted,
          loop: ac.loop,
          duckingEnabled: ac.duckingEnabled,
          duckingAmount: ac.duckingAmount,
          audioRole:
            ac.audioRole ??
            matchedOrig?.audioConfig?.audioRole ??
            (resolvedTrack === 'track_sound' ? 'sfx' : 'bgm'),
        },
      });
      continue;
    }

    if (clip.type === 'adjustment') {
      const adj = clip as AdjustmentClip;
      const permState = resolveUpdatedPermission(matchedOrig, adj, 'effect');
      components.push({
        ...(matchedOrig ?? {}),
        id: compId,
        kind: 'effect',
        name: adj.name || 'Adjustment Layer',
        startTime: adj.startTime,
        duration: adj.duration,
        trackId: adj.trackId || matchedOrig?.trackId || 'track_effects',
        layerOrder: matchedOrig?.layerOrder ?? 5,
        transitionIn: matchedOrig?.transitionIn ?? 'none',
        transitionDuration: matchedOrig?.transitionDuration ?? 0,
        fadeIn: adj.fadeIn ?? 0,
        fadeOut: adj.fadeOut ?? 0,
        locked: permState.locked,
        replaceable: permState.replaceable,
        permission: permState.permission,
        gaussianBlur: adj.gaussianBlur ?? 0,
        affectText: adj.affectText !== false,
        lut: adj.lut ? { ...adj.lut } : undefined,
        colorAdjustments: adj.colorAdjustments ? { ...adj.colorAdjustments } : undefined,
        effect: adj.effectConfig ? { ...adj.effectConfig } : undefined,
        transform: {
          x: 50,
          y: 50,
          widthPercent: 100,
          heightPercent: 100,
          rotation: 0,
          opacity: adj.opacity ?? 1,
        },
      });
    }
  }

  const origTracksMap = new Map(
    (normalizedBase.tracks ?? DEFAULT_TEMPLATE_TRACKS).map((t) => [t.id, t])
  );
  const defaultTrackOrderMap = new Map(
    DEFAULT_TEMPLATE_TRACKS.map((t) => [t.id, t.order])
  );
  const totalTracks = project.tracks.length;
  const syncedTracks: TemplateTrackDefinition[] = project.tracks.map((tr, idx) => {
    const orig = origTracksMap.get(tr.id);
    return {
      id: tr.id,
      kind: mapTrackKind(tr, orig),
      label: tr.label || orig?.label || tr.id,
      order: orig?.order ?? defaultTrackOrderMap.get(tr.id) ?? Math.max(1, totalTracks - idx),
      locked: Boolean(tr.locked),
      visible: tr.visible !== false,
      muted: Boolean(tr.muted),
    };
  });

  const hasIntro = components.some((c) => c.kind === 'intro');
  const hasOutro = components.some((c) => c.kind === 'outro');
  const totalDuration = Math.max(3, roundTime(getProjectDuration(project.clips)));
  const resolution = getResolutionForAspectRatio(project.aspectRatio);

  const nextTemplate = normalizeTemplateDefinition({
    ...normalizedBase,
    name: project.name.trim() ? project.name : normalizedBase.name,
    aspectRatio: project.aspectRatio,
    fps: project.fps || normalizedBase.fps || 30,
    resolution,
    totalDuration,
    updatedAt: Date.now(),
    introOutro: {
      ...normalizedBase.introOutro,
      useSharedIntro: hasIntro,
      useSharedOutro: hasOutro,
    },
    tracks: syncedTracks,
    globalColor: project.globalColor
      ? {
          adjustments: project.globalColor.adjustments ?? { ...DEFAULT_COLOR_ADJUSTMENTS },
          lut: project.globalColor.lut,
        }
      : normalizedBase.globalColor,
    components,
  });

  return syncTemplateMetadataWithComponents(nextTemplate);
}
