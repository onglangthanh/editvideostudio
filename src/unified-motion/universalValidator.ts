import { normalizeMotionTemplate } from '../motion-studio/types';
import { getMergedAvailableFonts } from '../utils/brandFontRegistry';
import {
  ensureUniversalSlotGovernance,
  motionGraphicToUniversal,
  motionTitleToUniversal,
} from './universalAdapter';
import {
  CompatibilityIssue,
  CompatibilityReport,
  UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
  UniversalFeatureFlag,
  UniversalMotionTemplate,
  UniversalTargetModule,
} from './universalTypes';

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function getUnsupportedFeaturesForTarget(
  features: UniversalFeatureFlag[],
  targetModule: UniversalTargetModule
): UniversalFeatureFlag[] {
  if (targetModule === 'motion_graphic') {
    return [];
  }
  const unsupported: UniversalFeatureFlag[] = [];
  for (const f of features) {
    if (f === 'threejs_3d') {
      unsupported.push(f);
    }
    if (f === 'photo_slots' && targetModule === 'motion_title') {
      unsupported.push(f);
    }
  }
  return unsupported;
}

export function validateAndMigrateUniversalTemplate(
  rawInput: unknown,
  targetModule: UniversalTargetModule = 'motion_title'
): { template: UniversalMotionTemplate | null; report: CompatibilityReport } {
  const issues: CompatibilityIssue[] = [];

  if (!isRecord(rawInput)) {
    return {
      template: null,
      report: {
        valid: false,
        canImport: false,
        schemaVersion: 'unknown',
        sourceKind: 'motion_title',
        targetModule,
        missingAssets: [],
        missingFonts: [],
        unsupportedFeatures: [],
        issues: [
          {
            severity: 'error',
            code: 'INVALID_JSON',
            message: 'Tệp mẫu không phải đối tượng JSON hợp lệ.',
          },
        ],
        summaryLabel: 'Không thể đọc cấu trúc mẫu',
      },
    };
  }

  let template: UniversalMotionTemplate | null = null;
  let migratedFromVersion: string | undefined;

  // Case 1: Native UniversalMotionTemplate (v2.0.0)
  if (rawInput.schemaVersion && isRecord(rawInput.metadata) && Array.isArray(rawInput.layers)) {
    const incomingVer = String(rawInput.schemaVersion);
    if (incomingVer !== UNIVERSAL_TEMPLATE_SCHEMA_VERSION) {
      migratedFromVersion = incomingVer;
      issues.push({
        severity: 'info',
        code: 'SCHEMA_MIGRATED',
        message: `Đã tự động nâng cấp schema từ phiên bản ${incomingVer} lên ${UNIVERSAL_TEMPLATE_SCHEMA_VERSION}.`,
      });
    }
    template = {
      ...(rawInput as unknown as UniversalMotionTemplate),
      schemaVersion: UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
    };
  }
  // Case 2: Wrapped export { template: ... }
  else if (isRecord(rawInput.template) && Array.isArray(rawInput.template.layers)) {
    migratedFromVersion = String(rawInput.schemaVersion || '1.x');
    if (rawInput.template.schemaVersion) {
      template = {
        ...(rawInput.template as unknown as UniversalMotionTemplate),
        schemaVersion: UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
      };
    } else {
      template = motionTitleToUniversal(
        rawInput.template as unknown as Parameters<typeof motionTitleToUniversal>[0]
      );
      issues.push({
        severity: 'info',
        code: 'MIGRATED_MOTION_TITLE',
        message: 'Đã chuyển đổi mẫu Motion Title v1 sang chuẩn Universal Motion v2.0.',
      });
    }
  }
  // Case 3: Legacy MotionTitleTemplate
  else if (Array.isArray(rawInput.layers) && rawInput.name && rawInput.canvasDimensions) {
    migratedFromVersion = '1.0-motion-title';
    template = motionTitleToUniversal(
      rawInput as unknown as Parameters<typeof motionTitleToUniversal>[0]
    );
    issues.push({
      severity: 'info',
      code: 'MIGRATED_MOTION_TITLE',
      message: 'Đã chuyển đổi tự động từ định dạng Motion Title v1.',
    });
  }
  // Case 4: Legacy MotionTemplateDefinition (Motion Studio)
  else if (isRecord(rawInput.sceneConfig) && isRecord(rawInput.photoSlots) && rawInput.name) {
    migratedFromVersion = '1.0-motion-graphic';
    const normalized = normalizeMotionTemplate(
      rawInput as unknown as Parameters<typeof normalizeMotionTemplate>[0]
    );
    template = motionGraphicToUniversal(normalized);
    issues.push({
      severity: 'info',
      code: 'MIGRATED_MOTION_GRAPHIC',
      message: 'Đã chuyển đổi tự động từ định dạng Motion Graphic v1.',
    });
  }

  if (!template) {
    return {
      template: null,
      report: {
        valid: false,
        canImport: false,
        schemaVersion: String(rawInput.schemaVersion || 'unknown'),
        sourceKind: 'motion_title',
        targetModule,
        missingAssets: [],
        missingFonts: [],
        unsupportedFeatures: [],
        issues: [
          {
            severity: 'error',
            code: 'UNRECOGNIZED_SCHEMA',
            message: 'Không nhận diện được định dạng Universal Motion Template hoặc mẫu Motion Studio/Title.',
          },
        ],
        summaryLabel: 'Định dạng không tương thích',
      },
    };
  }

  // Ensure stable IDs and groups consistency
  const usedIds = new Set<string>();
  template.layers = (template.layers || []).map((l, idx) => {
    let id = l.id && l.id.trim() ? l.id.trim() : `layer_${idx + 1}`;
    if (usedIds.has(id)) {
      id = `${id}_${idx + 1}`;
    }
    usedIds.add(id);
    return {
      ...l,
      id,
      zIndex: typeof l.zIndex === 'number' ? l.zIndex : idx + 1,
      visible: l.visible !== false,
      locked: Boolean(l.locked),
    };
  });

  template = ensureUniversalSlotGovernance(template);

  // Check missing assets (referenced URLs or missing bundled blobs)
  const missingAssets: string[] = [];
  for (const a of template.assets || []) {
    const uri = (a.uri || '').trim();
    if (!uri) {
      missingAssets.push(a.label || a.id);
      continue;
    }
    if (uri.startsWith('blob:') || uri.startsWith('file://')) {
      missingAssets.push(`${a.label || a.id} (link cục bộ tạm thời)`);
    }
  }
  for (const l of template.layers) {
    if ((l.type === 'image' || l.type === 'logo') && l.properties?.style?.imageSrc) {
      const src = l.properties.style.imageSrc.trim();
      if (src.startsWith('blob:') || src.startsWith('file://')) {
        if (!missingAssets.includes(l.name)) {
          missingAssets.push(`${l.name} (${src.slice(0, 24)}...)`);
        }
      }
    }
  }
  if (missingAssets.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_ASSETS',
      message: `Có ${missingAssets.length} tài nguyên ảnh/logo không thể truy cập trực tiếp (sẽ hiển thị khung vector thay thế cho đến khi bạn tải ảnh mới).`,
      detail: missingAssets.join(', '),
    });
  }

  // Check fonts availability
  const availableFonts = new Set(
    getMergedAvailableFonts().map((f) => f.toLowerCase())
  );
  const missingFonts: string[] = [];
  for (const fontRef of template.fonts || []) {
    const fam = (fontRef.family || '').trim();
    if (fam && !availableFonts.has(fam.toLowerCase())) {
      missingFonts.push(fam);
    }
  }
  if (missingFonts.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'MISSING_FONTS',
      message: `${missingFonts.length} font chưa có sẵn trong trình duyệt/Brand Kit (${missingFonts.join(', ')}). Hệ thống sẽ dự phòng sang font chữ tiếng Việt gần nhất.`,
      detail: missingFonts.join(', '),
    });
  }

  // Check unsupported features for target module
  const featuresUsed = template.compatibility?.featuresUsed || [];
  const unsupportedFeatures = getUnsupportedFeaturesForTarget(featuresUsed, targetModule);
  if (unsupportedFeatures.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'UNSUPPORTED_FEATURES',
      message: `Module đích (${targetModule}) chưa hỗ trợ trực tiếp: ${unsupportedFeatures.join(', ')}. Các layer 2D/chữ tương ứng vẫn được giữ nguyên.`,
      detail: unsupportedFeatures.join(', '),
    });
  }

  if (template.layers.length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_LAYERS',
      message: 'Mẫu không chứa layer nào để hiển thị.',
    });
  }

  const hasFatal = issues.some((i) => i.severity === 'error');
  const hasWarnings = issues.some((i) => i.severity === 'warning');

  return {
    template,
    report: {
      valid: !hasFatal,
      canImport: !hasFatal,
      schemaVersion: template.schemaVersion,
      migratedFromVersion,
      sourceKind: template.kind,
      targetModule,
      missingAssets,
      missingFonts,
      unsupportedFeatures,
      issues,
      summaryLabel: hasFatal
        ? 'Lỗi cấu trúc — không thể nhập'
        : hasWarnings
          ? 'Tương thích có cảnh báo (xem chi tiết)'
          : 'Tương thích hoàn toàn 100%',
    },
  };
}
