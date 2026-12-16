import type { AspectRatio, MediaAsset } from '../types/studio';
import {
  OVERLAY_CATEGORY_TAG_PRESETS,
  type MovAlphaCheckResult,
  type OutputNameTokenKey,
  type OutputNamingConfig,
} from './types';

export const DEFAULT_OUTPUT_NAME_ORDER: OutputNameTokenKey[] = [
  'name',
  'ratio',
  'overlay',
  'index',
];

export const DEFAULT_OUTPUT_NAMING: OutputNamingConfig = {
  baseName: '',
  overlayLabelMode: 'auto_from_overlay',
  overlayTag: 'Brand',
  ratioFormat: '16x9',
  includeFields: {
    name: true,
    ratio: true,
    overlay: true,
    index: true,
  },
  fieldOrder: [...DEFAULT_OUTPUT_NAME_ORDER],
  separator: '_',
};

export function mergeOutputNamingConfig(
  base?: Partial<OutputNamingConfig> | null,
  override?: Partial<OutputNamingConfig> | null
): OutputNamingConfig {
  const rawOrder =
    override?.fieldOrder && override.fieldOrder.length > 0
      ? override.fieldOrder
      : base?.fieldOrder && base.fieldOrder.length > 0
      ? base.fieldOrder
      : DEFAULT_OUTPUT_NAME_ORDER;
  const dedupedOrder: OutputNameTokenKey[] = [];
  for (const k of rawOrder) {
    if (
      (k === 'name' || k === 'ratio' || k === 'overlay' || k === 'index') &&
      !dedupedOrder.includes(k)
    ) {
      dedupedOrder.push(k);
    }
  }
  for (const k of DEFAULT_OUTPUT_NAME_ORDER) {
    if (!dedupedOrder.includes(k)) dedupedOrder.push(k);
  }

  return {
    baseName: override?.baseName ?? base?.baseName ?? DEFAULT_OUTPUT_NAMING.baseName,
    overlayLabelMode:
      override?.overlayLabelMode ??
      base?.overlayLabelMode ??
      DEFAULT_OUTPUT_NAMING.overlayLabelMode,
    overlayTag:
      override?.overlayTag ?? base?.overlayTag ?? DEFAULT_OUTPUT_NAMING.overlayTag,
    ratioFormat:
      override?.ratioFormat ?? base?.ratioFormat ?? DEFAULT_OUTPUT_NAMING.ratioFormat,
    includeFields: {
      ...DEFAULT_OUTPUT_NAMING.includeFields,
      ...(base?.includeFields || {}),
      ...(override?.includeFields || {}),
    },
    fieldOrder: dedupedOrder,
    separator: override?.separator ?? base?.separator ?? DEFAULT_OUTPUT_NAMING.separator,
  };
}

export function sanitizeFilenameToken(raw: string): string {
  return raw
    .trim()
    .replace(/\.mp4$/i, '')
    .replace(/[^\w\u00C0-\u1EF9-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '');
}

export function extractOverlayCategoryOrLabel(
  rawLabel?: string | null,
  explicitTag?: string | null
): string {
  const tagTrim = explicitTag?.trim();
  if (tagTrim) return sanitizeFilenameToken(tagTrim);
  const lbl = rawLabel?.trim() || '';
  if (!lbl) return '';
  const lower = lbl.toLowerCase();
  for (const preset of OVERLAY_CATEGORY_TAG_PRESETS) {
    if (lower.includes(preset.toLowerCase())) {
      return preset;
    }
  }
  const clean = sanitizeFilenameToken(lbl);
  if (/^Overlay(_\d+)?$/i.test(clean)) return '';
  return clean;
}

export function formatBatchOutputFilename(params: {
  naming?: Partial<OutputNamingConfig> | null;
  fallbackBaseName?: string;
  aspectRatio?: AspectRatio | string;
  overlayEnabled?: boolean;
  overlayLabelFromLayer?: string;
  itemIndex: number;
  padDigits?: number;
}): string {
  const cfg = mergeOutputNamingConfig(DEFAULT_OUTPUT_NAMING, params.naming);
  const sep = cfg.separator === '-' ? '-' : '_';
  const safeBase = sanitizeFilenameToken(
    cfg.baseName || params.fallbackBaseName || 'ThienLinh_Batch'
  );
  const rawRatio = (params.aspectRatio || '9:16').trim();
  const safeRatio = rawRatio.replace(':', cfg.ratioFormat === '16-9' ? '-' : 'x');
  const safeOverlay =
    cfg.overlayLabelMode === 'custom'
      ? sanitizeFilenameToken(cfg.overlayTag || '')
      : params.overlayEnabled === false
      ? ''
      : sanitizeFilenameToken(
          params.overlayLabelFromLayer || (params.overlayEnabled ? cfg.overlayTag : '') || ''
        );
  const safeIndex = String(Math.max(1, Math.round(params.itemIndex))).padStart(
    params.padDigits ?? 2,
    '0'
  );

  const tokenMap: Record<OutputNameTokenKey, string> = {
    name: safeBase,
    ratio: safeRatio,
    overlay: safeOverlay,
    index: safeIndex,
  };

  const parts: string[] = [];
  for (const key of cfg.fieldOrder) {
    if (!cfg.includeFields[key]) continue;
    const val = tokenMap[key];
    if (val) parts.push(val);
  }

  if (parts.length === 0) {
    return `${safeBase || 'Video'}${sep}${safeIndex}`;
  }
  return parts.join(sep);
}

/**
 * Inspects whether a MOV/WebM/PNG overlay asset carries browser-decodable alpha transparency
 * or if the user should use 'screen'/'lighten' blend mode / WebM VP9 alpha.
 */
export function detectMovAlphaSupport(
  asset?: Pick<MediaAsset, 'name' | 'mimeType' | 'type'> | null,
  fallbackName?: string,
  choiceId?: string
): MovAlphaCheckResult {
  const name = (asset?.name || fallbackName || '').toLowerCase();
  const mime = (asset?.mimeType || '').toLowerCase();

  if (
    (choiceId && (choiceId.startsWith('tpl_title:') || choiceId.startsWith('tpl_motion:'))) ||
    asset?.type === 'image' ||
    name.endsWith('.png') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.svg') ||
    name.endsWith('.webp') ||
    name.endsWith('.webm') ||
    mime.includes('png') ||
    mime.includes('jpeg') ||
    mime.includes('webp') ||
    mime.includes('webm')
  ) {
    return {
      hasAlphaWarning: false,
      confidence: 'supported_alpha',
    };
  }

  if (
    name.endsWith('.mov') ||
    mime.includes('quicktime') ||
    name.endsWith('.mp4') ||
    mime.includes('mp4')
  ) {
    return {
      hasAlphaWarning: true,
      confidence: 'opaque_recommended_screen',
      message:
        'Trình duyệt thường giải mã .MOV (H.264/HEVC) thành khung hình nền đen đặc thay vì kênh Alpha trong suốt. Hãy chọn Blend Mode "Screen" (hòa trộn tách nền đen) hoặc dùng định dạng WebM VP9 Alpha / PNG chuỗi.',
    };
  }

  return {
    hasAlphaWarning: false,
    confidence: 'unknown',
  };
}
