import {
  BrandAssetItem,
  CubeLutAsset,
  TemplateValidationIssue,
  VideoTemplateDefinition,
  resolveComponentPermission,
} from '../types/template';

export interface TemplateValidationReport {
  validForPublish: boolean;
  errors: TemplateValidationIssue[];
  warnings: TemplateValidationIssue[];
}

/**
 * Runs 11 pre-publish checks on a VideoTemplateDefinition before publishing.
 * Critical errors block publishing; warnings allow saving/publishing with notice.
 */
export function validateTemplateForPublish(params: {
  template: VideoTemplateDefinition;
  brandAssets: BrandAssetItem[];
  luts: CubeLutAsset[];
}): TemplateValidationReport {
  const { template, brandAssets, luts } = params;
  const errors: TemplateValidationIssue[] = [];
  const warnings: TemplateValidationIssue[] = [];
  const assetIds = new Set(brandAssets.map((a) => a.id));
  const lutIds = new Set(luts.map((l) => l.id));

  // 1. Metadata & naming
  if (!template.name.trim()) {
    errors.push({
      id: 'val_name',
      severity: 'error',
      code: 'MISSING_NAME',
      message: 'Template chưa có tên hiển thị.',
    });
  }

  // 2. Empty timeline
  if (template.components.length === 0) {
    errors.push({
      id: 'val_empty',
      severity: 'error',
      code: 'EMPTY_TIMELINE',
      message: 'Template chưa có thành phần/layer nào trên timeline.',
    });
  }

  // 3. Resolution & FPS sanity
  if (template.resolution.width < 320 || template.resolution.height < 320) {
    errors.push({
      id: 'val_res',
      severity: 'error',
      code: 'INVALID_RESOLUTION',
      message: 'Độ phân giải đầu ra không hợp lệ (tối thiểu 320px).',
    });
  }
  if (![24, 25, 30, 60].includes(template.fps)) {
    warnings.push({
      id: 'val_fps',
      severity: 'warning',
      code: 'UNUSUAL_FPS',
      message: `FPS đang đặt là ${template.fps}. Khuyên dùng 24 hoặc 30 fps để tối ưu trên điện thoại Android.`,
    });
  }

  // 4. Global LUT check
  if (template.globalColor?.lut?.enabled && template.globalColor.lut.lutId) {
    if (!lutIds.has(template.globalColor.lut.lutId)) {
      errors.push({
        id: 'val_global_lut',
        severity: 'error',
        code: 'MISSING_GLOBAL_LUT',
        message: 'LUT màu toàn cục đang tham chiếu tệp .cube không còn tồn tại.',
      });
    }
  }

  // 5. Per-component checks (duration, media/asset ref, LUT ref, audio clipping, text length)
  const byTrack = new Map<string, typeof template.components>();
  let replaceableOrEditableCount = 0;

  for (const comp of template.components) {
    const perm = resolveComponentPermission(comp);
    if (perm === 'replaceable' || perm === 'editable' || perm === 'optional') {
      replaceableOrEditableCount++;
    }

    if (comp.duration <= 0 || comp.startTime < 0) {
      errors.push({
        id: `val_dur_${comp.id}`,
        severity: 'error',
        code: 'INVALID_TIMING',
        componentId: comp.id,
        message: `Layer "${comp.name}" có thời điểm bắt đầu hoặc thời lượng không hợp lệ (${comp.duration}s).`,
      });
    }

    if (comp.brandAssetId && !assetIds.has(comp.brandAssetId)) {
      errors.push({
        id: `val_asset_${comp.id}`,
        severity: 'error',
        code: 'MISSING_BRAND_ASSET',
        componentId: comp.id,
        message: `Layer "${comp.name}" tham chiếu tài nguyên thương hiệu đã bị xóa.`,
      });
    }

    if (comp.overlayConfig?.brandAssetId && !assetIds.has(comp.overlayConfig.brandAssetId)) {
      errors.push({
        id: `val_ov_asset_${comp.id}`,
        severity: 'error',
        code: 'MISSING_OVERLAY_ASSET',
        componentId: comp.id,
        message: `Overlay "${comp.name}" bị thiếu tài nguyên hình ảnh thương hiệu.`,
      });
    }

    if (comp.lut?.enabled && comp.lut.lutId && !lutIds.has(comp.lut.lutId)) {
      errors.push({
        id: `val_lut_${comp.id}`,
        severity: 'error',
        code: 'MISSING_CLIP_LUT',
        componentId: comp.id,
        message: `Layer "${comp.name}" gắn LUT .cube không tồn tại.`,
      });
    }

    if (comp.kind === 'text' && (!comp.textConfig || !comp.textConfig.text.trim())) {
      warnings.push({
        id: `val_txt_${comp.id}`,
        severity: 'warning',
        code: 'EMPTY_TEXT',
        componentId: comp.id,
        message: `Lớp chữ "${comp.name}" hiện đang trống nội dung.`,
      });
    }

    if (comp.kind === 'audio' && comp.audioConfig) {
      const effectiveVol = comp.audioConfig.volume * (comp.audioConfig.gain ?? 1);
      if (effectiveVol > 1.85 && !comp.audioConfig.muted) {
        warnings.push({
          id: `val_aud_clip_${comp.id}`,
          severity: 'warning',
          code: 'AUDIO_CLIPPING_RISK',
          componentId: comp.id,
          message: `Âm thanh "${comp.name}" có mức khuếch đại cao (${Math.round(effectiveVol * 100)}%), có thể bị vỡ tiếng.`,
        });
      }
      if (
        !comp.audioConfig.useAmbientPreset &&
        !comp.audioConfig.mediaId &&
        !comp.audioConfig.brandAssetId
      ) {
        errors.push({
          id: `val_aud_src_${comp.id}`,
          severity: 'error',
          code: 'MISSING_AUDIO_SOURCE',
          componentId: comp.id,
          message: `Track âm thanh "${comp.name}" chưa chọn tệp nhạc hoặc nhạc mặc định.`,
        });
      }
    }

    if (
      perm === 'replaceable' &&
      comp.replaceableRules &&
      comp.replaceableRules.minDuration > comp.replaceableRules.maxDuration
    ) {
      errors.push({
        id: `val_rules_${comp.id}`,
        severity: 'error',
        code: 'INVALID_SLOT_RULES',
        componentId: comp.id,
        message: `Ô thay thế "${comp.name}" có thời lượng tối thiểu lớn hơn thời lượng tối đa.`,
      });
    }

    const list = byTrack.get(comp.trackId) ?? [];
    list.push(comp);
    byTrack.set(comp.trackId, list);
  }

  // 6. Same-track overlap detection on video track
  const videoTrackItems = (byTrack.get('track_video') ?? []).sort(
    (a, b) => a.startTime - b.startTime
  );
  for (let i = 1; i < videoTrackItems.length; i++) {
    const prev = videoTrackItems[i - 1];
    const curr = videoTrackItems[i];
    if (curr.startTime < prev.startTime + prev.duration - 0.05) {
      errors.push({
        id: `val_overlap_${curr.id}`,
        severity: 'error',
        code: 'TRACK_OVERLAP',
        componentId: curr.id,
        message: `Hai phân đoạn "${prev.name}" và "${curr.name}" trên Track Video đang chồng lấn thời gian.`,
      });
    }
  }

  // 7. Total duration check
  const computedEnd = template.components.reduce(
    (m, c) => Math.max(m, c.startTime + c.duration),
    0
  );
  if (computedEnd < 1) {
    errors.push({
      id: 'val_total_dur',
      severity: 'error',
      code: 'SHORT_TOTAL_DURATION',
      message: 'Tổng thời lượng template quá ngắn (< 1 giây).',
    });
  }

  // 8. Usability warning when all components are locked
  if (template.components.length > 0 && replaceableOrEditableCount === 0) {
    warnings.push({
      id: 'val_all_locked',
      severity: 'warning',
      code: 'NO_REPLACEABLE_OR_EDITABLE',
      message:
        'Template đang khóa toàn bộ các layer. Người dùng thông thường sẽ không thể thay video hay sửa chữ.',
    });
  }

  return {
    validForPublish: errors.length === 0,
    errors,
    warnings,
  };
}
