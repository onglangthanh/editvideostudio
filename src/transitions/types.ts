import type { TransitionType } from '../types/studio';

export type TransitionCategoryId =
  | 'direct'
  | 'fade_dissolve'
  | 'wipe'
  | 'slide'
  | 'circle'
  | 'geometric'
  | 'smooth'
  | 'flash_pixel'
  | 'squeeze'
  | 'zoom'
  | 'cover_reveal';

export type TransitionCompatibilityStatus =
  | 'unknown'
  | 'supported'
  | 'unsupported';

export type TransitionRuntimeState =
  | 'supported'
  | 'unsupported'
  | 'disabled_by_admin'
  | 'preview_failed';

export type TransitionEngineKind =
  | 'direct_concat'
  | 'lightweight_fade'
  | 'xfade';

export interface TransitionRegistryItem {
  /** Immutable unique ID (also matches FFmpeg xfade identifier or 'hard_cut') */
  id: string;
  nameEn: string;
  nameVi: string;
  categoryId: TransitionCategoryId;
  categoryLabel: string;
  /** Direct FFmpeg xfade transition name or 'concat' for Hard Cut */
  ffmpegIdentifier: string;
  /** Corresponding studio clip TransitionType */
  clipTransitionType: TransitionType;
  engineKind: TransitionEngineKind;
  descriptionVi: string;
  defaultDurationSec: number;
  supportsIntensity: boolean;
  /** Verified support status on current FFmpeg.wasm build */
  ffmpegSupported: TransitionCompatibilityStatus;
  /** Whether Admin allows regular users to see & pick this effect */
  adminEnabled: boolean;
  isRecommended: boolean;
  isDefault: boolean;
  sortOrder: number;
  previewStatus: 'idle' | 'ok' | 'failed';
  previewError?: string;
  favorite?: boolean;
}

export interface TransitionCategoryMeta {
  id: TransitionCategoryId;
  label: string;
  shortLabel: string;
}

export type TransitionSelectionMode =
  | 'none'
  | 'random'
  | 'fixed'
  | 'weighted_random';

export type TransitionFrequencyMode =
  | 'every_cut'
  | 'every_2'
  | 'every_3'
  | 'random_prob';

export type EndingTransitionId =
  | 'none'
  | 'fade'
  | 'fadeblack'
  | 'fadewhite';

export interface TransitionProfileSettings {
  mode: TransitionSelectionMode;
  fixedEffectId: string;
  allowedEffectIds: string[];
  /** Weights keyed by transition id, e.g. { hard_cut: 65, dissolve: 20, pixelize: 10, wipeleft: 5 } */
  weights: Record<string, number>;
  durationSec: number;
  frequency: TransitionFrequencyMode;
  /** 0.1..1 probability used when frequency === 'random_prob' */
  frequencyProbability: number;
  /** 0..1 intensity hint for effects that support it */
  intensity: number;
  endingTransition: EndingTransitionId;
  endingDurationSec: number;
  /** Safe policy when an effect is disabled or unsupported */
  fallbackPolicy: 'hard_cut';
}

export interface TransitionAdminOverrideItem {
  id: string;
  adminEnabled: boolean;
  sortOrder: number;
  isRecommended: boolean;
  defaultDurationSec: number;
  ffmpegSupported?: TransitionCompatibilityStatus;
  previewStatus?: 'idle' | 'ok' | 'failed';
  previewError?: string;
}

export interface TransitionAdminGovernanceConfig {
  version: number;
  defaultTransitionId: string;
  defaultDurationSec: number;
  ffmpegProbeSummary?: {
    probedAt: number;
    coreVersionHint: string;
    supportedXfadeCount: number;
    supportedXfadeNames: string[];
  };
  items: Record<string, TransitionAdminOverrideItem>;
  updatedAt: number;
  updatedBy: string;
}

export interface TransitionAuditLogEntry {
  id: string;
  at: number;
  actorName: string;
  actorRole: 'admin' | 'editor';
  action: string;
  summary: string;
}

export interface TransitionResolutionIssue {
  effectId: string;
  reason: 'disabled_by_admin' | 'unsupported' | 'unknown_effect' | 'preview_failed';
  message: string;
}

export interface ResolvedCutTransition {
  cutIndex: number;
  transitionId: string;
  clipTransitionType: TransitionType;
  ffmpegIdentifier: string;
  durationSec: number;
  intensity: number;
  isHardCut: boolean;
  fellBackFromId?: string;
  fallbackReason?: string;
}
