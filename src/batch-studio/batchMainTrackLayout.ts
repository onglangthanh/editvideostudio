import { roundTime } from '../utils/timecode';
import type {
  BatchOverlayLayerItem,
  BatchSceneClip,
  BatchVideoItem,
} from './types';

export type MainTrackSegment =
  | {
      kind: 'intro';
      start: number;
      duration: number;
      end: number;
    }
  | {
      kind: 'scene';
      scene: BatchSceneClip;
      sceneIndex: number;
      start: number;
      duration: number;
      end: number;
    }
  | {
      kind: 'insert';
      overlay: BatchOverlayLayerItem;
      start: number;
      duration: number;
      end: number;
    }
  | {
      kind: 'outro';
      start: number;
      duration: number;
      end: number;
    };

export interface MainTrackLayoutSummary {
  segments: MainTrackSegment[];
  introDuration: number;
  scenesDuration: number;
  insertDuration: number;
  bodyDuration: number;
  outroDuration: number;
  rawTotalDuration: number;
}

export function buildMainTrackSequence(video: BatchVideoItem): MainTrackLayoutSummary {
  const introDuration = video.intro.enabled
    ? roundTime(Math.max(0, video.intro.durationSec || 0))
    : 0;
  const outroDuration = video.outro.enabled
    ? roundTime(Math.max(0, video.outro.durationSec || 0))
    : 0;
  const sortedScenes = [...video.scenes].sort((a, b) => a.order - b.order);

  const insertOverlays = [...video.overlays]
    .map((ov, idx) => ({ ov, idx }))
    .filter(({ ov }) => ov.enabled && ov.displayMode === 'insert')
    .sort((a, b) => (a.ov.layerOrder ?? a.idx) - (b.ov.layerOrder ?? b.idx))
    .map(({ ov }) => ov);

  const beforeIntro: BatchOverlayLayerItem[] = [];
  const afterIntro: BatchOverlayLayerItem[] = [];
  const afterSceneMap = new Map<number, BatchOverlayLayerItem[]>();
  const beforeOutro: BatchOverlayLayerItem[] = [];

  // Precompute cumulative scene end timestamps for 'at_time' placement mapping
  const sceneEndBounds: number[] = [];
  let acc = introDuration;
  for (const sc of sortedScenes) {
    acc = roundTime(acc + Math.max(0.2, sc.duration || 0));
    sceneEndBounds.push(acc);
  }

  for (const ov of insertOverlays) {
    const placement = ov.insertPlacement || 'after_intro';
    if (placement === 'before_intro') {
      beforeIntro.push(ov);
    } else if (placement === 'before_outro') {
      beforeOutro.push(ov);
    } else if (placement === 'after_scene_index') {
      const idx = Math.max(
        1,
        Math.min(sortedScenes.length, Math.round(ov.insertSceneIndex ?? 1))
      );
      if (sortedScenes.length === 0) {
        afterIntro.push(ov);
      } else {
        const list = afterSceneMap.get(idx) ?? [];
        list.push(ov);
        afterSceneMap.set(idx, list);
      }
    } else if (placement === 'at_time') {
      const t = Math.max(0, ov.startTime || 0);
      if (t <= 0.05 && introDuration > 0) {
        beforeIntro.push(ov);
      } else if (t <= introDuration + 0.05 || sortedScenes.length === 0) {
        afterIntro.push(ov);
      } else {
        let matchedIdx = sortedScenes.length;
        for (let i = 0; i < sceneEndBounds.length; i++) {
          if (t <= sceneEndBounds[i] + 0.05) {
            matchedIdx = i + 1;
            break;
          }
        }
        const list = afterSceneMap.get(matchedIdx) ?? [];
        list.push(ov);
        afterSceneMap.set(matchedIdx, list);
      }
    } else {
      afterIntro.push(ov);
    }
  }

  const segments: MainTrackSegment[] = [];
  let cursor = 0;
  let scenesDuration = 0;
  let insertDuration = 0;

  const pushInsert = (ov: BatchOverlayLayerItem) => {
    const dur = roundTime(Math.max(0.25, ov.durationSec || 4));
    const start = roundTime(cursor);
    const end = roundTime(start + dur);
    segments.push({ kind: 'insert', overlay: ov, start, duration: dur, end });
    cursor = end;
    insertDuration = roundTime(insertDuration + dur);
  };

  for (const ov of beforeIntro) pushInsert(ov);

  if (introDuration > 0) {
    const start = roundTime(cursor);
    const end = roundTime(start + introDuration);
    segments.push({ kind: 'intro', start, duration: introDuration, end });
    cursor = end;
  }

  for (const ov of afterIntro) pushInsert(ov);

  sortedScenes.forEach((sc, idx) => {
    const dur = roundTime(Math.max(0.2, sc.duration || 0));
    const start = roundTime(cursor);
    const end = roundTime(start + dur);
    segments.push({ kind: 'scene', scene: sc, sceneIndex: idx, start, duration: dur, end });
    cursor = end;
    scenesDuration = roundTime(scenesDuration + dur);

    const afterThis = afterSceneMap.get(idx + 1);
    if (afterThis) {
      for (const ov of afterThis) pushInsert(ov);
    }
  });

  for (const ov of beforeOutro) pushInsert(ov);

  if (outroDuration > 0) {
    const start = roundTime(cursor);
    const end = roundTime(start + outroDuration);
    segments.push({ kind: 'outro', start, duration: outroDuration, end });
    cursor = end;
  }

  return {
    segments,
    introDuration,
    scenesDuration,
    insertDuration,
    bodyDuration: roundTime(scenesDuration + insertDuration),
    outroDuration,
    rawTotalDuration: roundTime(cursor),
  };
}
