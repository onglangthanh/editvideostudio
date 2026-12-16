import { AspectRatio, MediaAsset } from '../types/studio';

export const MUSIC_SYNC_ALGORITHM_VERSION = 'ms-algo-1.1.0';
export const MUSIC_SYNC_ANALYSIS_VERSION = 3;

export type EditingStyle = 'dynamic' | 'cinematic' | 'social_media' | 'minimal';
export type SelectionMode = 'auto' | 'manual';
export type ShotDurationMode = 'auto' | 'custom';
export type MusicDurationPreset = 'full' | '30s' | '45s' | '60s' | '90s' | 'custom';
export type PacingInputMode = 'music_beat' | 'rhythm_sequence';

export type MusicSyncStatus =
  | 'idle'
  | 'validating'
  | 'analyzing_music'
  | 'analyzing_videos'
  | 'generating'
  | 'preview_ready'
  | 'applying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface MusicSyncNotification {
  id: string;
  level: 'error' | 'warning' | 'info';
  title: string;
  message: string;
  actionHint?: string;
}

// 1. Music Analysis Group
export interface EnergyRegion {
  start: number;
  end: number;
  avgEnergy: number;
}

export interface TempoChangeEvent {
  time: number;
  fromBpm: number;
  toBpm: number;
}

export interface MusicAnalysisResult {
  musicAssetId: string;
  fingerprint: string;
  duration: number;
  bpm: number;
  beatIntervalSec: number;
  beatTimestamps: number[];
  strongBeats: number[];
  barPositions: number[];
  phraseBoundaries: number[]; // structural musical phrase boundaries (seconds)
  energyCurve: number[]; // normalized 0..1 at energyHopSec intervals
  energyHopSec: number;
  highEnergyRegions: EnergyRegion[];
  lowEnergyRegions: EnergyRegion[];
  tempoChanges: TempoChangeEvent[];
  confidence: number; // 0..1
  usedFallbackGrid: boolean;
  warnings: string[];
  algorithmVersion: string;
  analysisVersion: number;
  createdAt: number;
}

export interface MusicTrimRegion {
  originalDuration: number;
  targetPreset: MusicDurationPreset;
  targetDuration: number;
  musicStart: number;
  musicEnd: number;
  selectedDuration: number;
  autoRecommendedStart: number;
  autoRecommendedEnd: number;
  qualityScore: number;
  startAnchorType: 'bar' | 'strong_beat' | 'phrase_start' | 'energy_rise' | 'adaptive';
  endAnchorType: 'bar' | 'strong_beat' | 'phrase_end' | 'energy_resolve' | 'track_end' | 'adaptive';
  isManualOverride: boolean;
  warnings: string[];
}

// 2. Source Analysis Group
export interface VideoSegmentRange {
  start: number;
  end: number;
}

export interface VideoWindowSample {
  start: number;
  end: number;
  motionScore: number; // 0..1
  brightnessScore: number; // 0..1 (higher = well exposed)
  meanLuma: number; // 0..1 raw luma
  visualVariation: number; // 0..1
  sharpnessScore?: number; // 0..1 high-frequency edge detail vs blur
  isBlack: boolean;
  isFreeze: boolean;
  isFlash?: boolean; // sudden luma jump causing visual strobe/flicker
  isHighShake?: boolean; // excessive camera shake/motion blur
  qualityScore: number; // 0..1
}

export interface SmartTrimCandidate {
  region: 'start' | 'middle' | 'end' | 'highlight';
  inPoint: number;
  maxOutPoint: number;
  usableDuration: number;
  motionScore: number;
  brightnessScore: number;
  visualVariation: number;
  score: number;
}

export interface SourceVideoAnalysis {
  sourceAssetId: string;
  fingerprint: string;
  duration: number;
  fps: number;
  isVfr?: boolean;
  width: number;
  height: number;
  canDecode: boolean;
  decodeError?: string;
  blackSegments: VideoSegmentRange[];
  freezeSegments: VideoSegmentRange[];
  flashSegments?: VideoSegmentRange[];
  motionScore: number; // 0..1
  brightnessScore: number; // 0..1
  visualVariationScore: number; // 0..1
  sharpnessScore?: number; // 0..1
  sampleWindows: VideoWindowSample[];
  smartTrimCandidates: SmartTrimCandidate[];
  analysisQuality: 'full' | 'adaptive_low';
  algorithmVersion: string;
  analysisVersion: number;
  createdAt: number;
}

// 3. Editing Configuration Group
export interface MusicSyncConfig {
  pacingMode?: PacingInputMode;
  musicAssetId: string | null;
  selectedSourceIds: string[]; // pool in auto mode, exact list in manual mode
  aspectRatio: AspectRatio;
  editingStyle: EditingStyle;
  selectionMode: SelectionMode;
  sceneCount: number; // 5..60
  smartOrder: boolean; // default true
  adaptiveBeatDistribution: boolean; // default true
  strongBeatPriority: boolean; // default true
  hardCut: boolean; // always true (Hard Cut)
  muteOriginalAudio: boolean; // default true
  shotDurationMode: ShotDurationMode;
  minShotDuration: number; // used when shotDurationMode === 'custom'
  maxShotDuration: number; // used when shotDurationMode === 'custom'
  musicDurationPreset?: MusicDurationPreset;
  customTargetDuration?: number;
  rhythmTotalDuration?: number;
  rhythmSequenceInput?: string;
  rhythmOptionalMusicAssetId?: string | null;
}

// 4. Generated Sequence Group
export type CutAnchorType =
  | 'bar'
  | 'strong_beat'
  | 'energy_peak'
  | 'beat'
  | 'adaptive'
  | 'rhythm_slot'
  | 'end_boundary';

export interface MusicSyncScene {
  sceneId: string;
  sceneOrder: number; // 0-indexed
  sourceAssetId: string;
  sourceIn: number; // seconds in source video
  sourceOut: number; // seconds in source video
  timelineIn: number; // seconds on sequence timeline
  timelineOut: number; // seconds on sequence timeline
  duration: number; // timelineOut - timelineIn
  beatReferences: number[]; // beat timestamps inside or anchoring this scene
  cutType: CutAnchorType;
  muteOriginalAudio: boolean;
  speed?: number;
  loop?: boolean;
  trimRegionLabel: 'Đầu' | 'Giữa' | 'Cuối' | 'Điểm nhấn' | 'Thủ công' | 'Tự lặp';
  manuallyEdited?: boolean;
  selectedForRegen?: boolean;
  missingSource?: boolean;
}

export interface GeneratedMusicSyncSequence {
  sequenceId: string;
  previewVersion: number;
  pacingMode?: PacingInputMode;
  rhythmPattern?: string;
  musicAssetId: string | null;
  originalMusicDuration?: number; // full original file duration
  musicStart?: number; // trim start in original audio file
  musicEnd?: number; // trim end in original audio file
  musicDuration: number; // exact duration of selected music region (0 if no music)
  totalDuration: number; // frame-aligned video end
  fps: number;
  aspectRatio: AspectRatio;
  editingStyle: EditingStyle;
  scenes: MusicSyncScene[];
  resolvedMinShot: number;
  resolvedMaxShot: number;
  warnings: string[];
  createdAt: number;
}

// 5. Editing History & Preview Persistence Group
export interface MusicSyncHistoryEntry {
  version: number;
  action:
    | 'generate'
    | 'regenerate_all'
    | 'regenerate_scene'
    | 'regenerate_selected'
    | 'shuffle'
    | 'manual_edit';
  timestamp: number;
  summary: string;
}

export interface PersistedMusicSyncPreviewState {
  id: 'active_preview';
  previewVersion: number;
  config: MusicSyncConfig;
  sequence: GeneratedMusicSyncSequence;
  musicAnalysis: MusicAnalysisResult | null;
  musicTrim?: MusicTrimRegion | null;
  videoAnalyses: Record<string, SourceVideoAnalysis>;
  history: MusicSyncHistoryEntry[];
  assetDescriptors: Array<Omit<MediaAsset, 'blob' | 'objectUrl'>>;
  savedAt: number;
}

export interface DeviceCapabilityProfile {
  cores: number;
  deviceMemoryGb: number | null;
  supportsWebCodecs: boolean;
  supportsOffscreenCanvas: boolean;
  supportsWorkers: boolean;
  isLowEndDevice: boolean;
  recommendedConcurrency: number;
  sampleDensity: 'full' | 'adaptive_low';
}

export function buildAssetFingerprint(asset: Pick<MediaAsset, 'name' | 'size' | 'duration' | 'type' | 'mimeType'>): string {
  const durMs = Math.round((asset.duration || 0) * 1000);
  return `${asset.type}:${asset.name}:${asset.size}:${durMs}:${asset.mimeType || 'unknown'}`;
}
