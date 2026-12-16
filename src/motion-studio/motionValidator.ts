import {
  MotionTemplateDefinition,
  MotionValidationIssue,
  MotionValidationResult,
} from './types';

export function validateMotionTemplate(
  template: MotionTemplateDefinition,
  allTemplates?: MotionTemplateDefinition[]
): MotionValidationResult {
  const errors: MotionValidationIssue[] = [];
  const warnings: MotionValidationIssue[] = [];

  if (!template.id || !/^[a-zA-Z0-9_-]+$/.test(template.id)) {
    errors.push({
      id: 'err_id',
      severity: 'error',
      code: 'INVALID_ID',
      message: 'Mã ID template không hợp lệ (chỉ chứa chữ, số, _ hoặc -).',
    });
  }

  if (!template.code.trim()) {
    errors.push({
      id: 'err_code',
      severity: 'error',
      code: 'MISSING_CODE',
      message: 'Thiếu mã định danh template (VD: A01, B02).',
    });
  }

  if (!template.name.trim()) {
    errors.push({
      id: 'err_name',
      severity: 'error',
      code: 'MISSING_NAME',
      message: 'Tên template không được để trống.',
    });
  }

  if (allTemplates && allTemplates.length > 0) {
    const dupCode = allTemplates.find(
      (t) =>
        t.id !== template.id &&
        t.code.trim().toLowerCase() === template.code.trim().toLowerCase()
    );
    if (dupCode) {
      errors.push({
        id: 'err_dup_code',
        severity: 'error',
        code: 'DUPLICATE_CODE',
        message: `Mã "${template.code}" đang bị trùng với mẫu "${dupCode.name}".`,
      });
    }
  }

  if (template.durationSec < 4 || template.durationSec > 60) {
    errors.push({
      id: 'err_duration',
      severity: 'error',
      code: 'INVALID_DURATION',
      message: 'Thời lượng mẫu phải nằm trong khoảng từ 4 đến 60 giây.',
    });
  }

  if (![24, 30, 60].includes(template.fps)) {
    errors.push({
      id: 'err_fps',
      severity: 'error',
      code: 'INVALID_FPS',
      message: 'FPS phải là 24, 30 hoặc 60.',
    });
  }

  if (!template.supportedAspectRatios || template.supportedAspectRatios.length === 0) {
    errors.push({
      id: 'err_ratios',
      severity: 'error',
      code: 'NO_ASPECT_RATIOS',
      message: 'Cần bật ít nhất 1 tỷ lệ khung hình (9:16, 16:9 hoặc 1:1).',
    });
  } else if (!template.supportedAspectRatios.includes(template.defaultAspectRatio)) {
    errors.push({
      id: 'err_default_ratio',
      severity: 'error',
      code: 'DEFAULT_RATIO_UNSUPPORTED',
      message: 'Tỷ lệ mặc định chưa nằm trong danh sách tỷ lệ được hỗ trợ.',
    });
  }

  if (template.photoSlots.minCount < 1 || template.photoSlots.maxCount < template.photoSlots.minCount) {
    errors.push({
      id: 'err_photo_bounds',
      severity: 'error',
      code: 'INVALID_PHOTO_SLOTS',
      message: 'Số lượng ảnh tối thiểu/tối đa chưa hợp lệ (min >= 1 và max >= min).',
    });
  }

  if (!template.sceneConfig?.archetype) {
    errors.push({
      id: 'err_archetype',
      severity: 'error',
      code: 'MISSING_ARCHETYPE',
      message: 'Thiếu cấu trúc chuyển động (sceneConfig.archetype).',
    });
  }

  if (template.sceneConfig.renderEngine === '3d' && !template.sceneConfig.camera3d) {
    warnings.push({
      id: 'warn_cam3d',
      severity: 'warning',
      code: 'DEFAULT_3D_CAMERA',
      message: 'Mẫu 3D chưa cấu hình camera3d riêng, hệ thống sẽ dùng thông số camera chuẩn.',
    });
  }

  const unlockedTexts = template.textFields.filter((f) => !f.locked);
  if (unlockedTexts.length === 0) {
    warnings.push({
      id: 'warn_all_locked',
      severity: 'warning',
      code: 'ALL_TEXT_LOCKED',
      message: 'Toàn bộ trường chữ đang bị khóa; người dùng cuối sẽ không thể nhập nội dung chữ.',
    });
  }

  if (!template.description.trim()) {
    warnings.push({
      id: 'warn_desc',
      severity: 'warning',
      code: 'EMPTY_DESCRIPTION',
      message: 'Nên bổ sung mô tả ngắn để người dùng dễ chọn đúng mẫu.',
    });
  }

  if (!template.thumbnailDataUrl) {
    warnings.push({
      id: 'warn_thumb',
      severity: 'warning',
      code: 'AUTO_THUMBNAIL',
      message: 'Chưa có ảnh preview tải lên; đang sử dụng ảnh xem trước tự động từ cấu hình mẫu.',
    });
  }

  return {
    canPublish: errors.length === 0,
    errors,
    warnings,
  };
}

export function validateMotionTemplateJsonImport(
  raw: unknown
): { ok: true; items: Partial<MotionTemplateDefinition>[] } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Tệp JSON không phải đối tượng hoặc mảng template hợp lệ.' };
  }

  const list: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { templates?: unknown }).templates)
    ? ((raw as { templates: unknown[] }).templates)
    : [raw];

  if (list.length === 0) {
    return { ok: false, error: 'Không tìm thấy cấu hình template nào trong tệp JSON.' };
  }

  const validItems: Partial<MotionTemplateDefinition>[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Mục thứ ${i + 1} trong JSON không hợp lệ.` };
    }
    const obj = item as Record<string, unknown>;
    if (!obj.id && !obj.code) {
      return { ok: false, error: `Mục thứ ${i + 1} thiếu mã id/code.` };
    }
    validItems.push(obj as Partial<MotionTemplateDefinition>);
  }

  return { ok: true, items: validItems };
}
