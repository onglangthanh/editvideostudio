import { classifyLayoutGroup } from './canvasSizing';
import {
  AdaptiveLayoutGroup,
  AnyGalleryTemplateId,
  Gallery3DConfig,
  Gallery3DOverlayZoneMode,
  SafeAreaWarning,
} from './types';

export interface AdaptiveCompositionMetrics {
  canvasWidth: number;
  canvasHeight: number;
  aspect: number;
  layoutGroup: AdaptiveLayoutGroup;
  fovDeg: number;
  nominalDist: number;
  halfWAtNominal: number;
  halfHAtNominal: number;
  /** Multiplier applied to 3D card dimensions so cards fit the actual canvas area nicely without shrinking excessively */
  cardScaleFactor: number;
  /** Target simultaneous visible cards along primary axis */
  simultaneousCount: number;
  /** Recommended grid columns & rows for wall/grid templates */
  preferredCols: number;
  preferredRows: number;
  /** Horizontal & vertical spread multipliers relative to 16:9 baseline */
  spreadXScale: number;
  spreadYScale: number;
  /** Camera distance multiplier relative to 16:9 baseline */
  camDistScale: number;
  /** Brand (Text + Logo) safe placement zone metrics in camera space */
  brandTextWidthRatio: number;
  brandScaleFactor: number;
  /** Normalized frustum center bias for overlayZoneMode (-0.35 .. +0.35) */
  zoneBiasX: number;
  zoneBiasY: number;
  /** Architecture flags for Environment adaptation */
  compactVerticalArchitecture: boolean;
  architectureWidthScale: number;
  architectureHeightScale: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function resolveOverlayZoneBias(mode: Gallery3DOverlayZoneMode): {
  biasX: number;
  biasY: number;
  label: string;
  reservedDescription: string;
} {
  switch (mode) {
    case 'left_focus':
      return {
        biasX: -0.24,
        biasY: 0,
        label: 'Dồn trái (Chừa phải)',
        reservedDescription: 'Tập trung trình diễn bên trái, chừa khoảng trống bên phải để ghép video khác',
      };
    case 'right_focus':
      return {
        biasX: 0.24,
        biasY: 0,
        label: 'Dồn phải (Chừa trái)',
        reservedDescription: 'Tập trung trình diễn bên phải, chừa khoảng trống bên trái để ghép video khác',
      };
    case 'top_band':
      return {
        biasX: 0,
        biasY: 0.22,
        label: 'Dải trên (Chừa dưới)',
        reservedDescription: 'Đẩy bố cục lên nửa trên, chừa không gian dưới cho phụ đề/nội dung video chính',
      };
    case 'bottom_band':
      return {
        biasX: 0,
        biasY: -0.22,
        label: 'Dải dưới (Chừa trên)',
        reservedDescription: 'Đẩy bố cục xuống dải dưới kiểu lower-third banner overlay',
      };
    default:
      return {
        biasX: 0,
        biasY: 0,
        label: 'Toàn khung (Cân đối)',
        reservedDescription: 'Sử dụng toàn bộ vùng an toàn của canvas',
      };
  }
}

/**
 * Computes full camera, frustum, card scaling, grid division, and brand placement metrics
 * for ANY canvas aspect ratio (including wide banners 2560x640, 1920x600, 1200x400,
 * vertical banners 800x1200, 400x1200, square 1:1, and classic 16:9 / 9:16).
 */
export function computeAdaptiveCompositionMetrics(
  canvasWidth: number,
  canvasHeight: number,
  photoCount: number,
  config: Pick<
    Gallery3DConfig,
    'overlayZoneMode' | 'safeAreaEnabled' | 'safeAreaMarginPct' | 'photoDensity' | 'photoSpacing'
  >
): AdaptiveCompositionMetrics {
  const w = Math.max(120, Math.round(canvasWidth));
  const h = Math.max(120, Math.round(canvasHeight));
  const aspect = w / h;
  const layoutGroup = classifyLayoutGroup(w, h);
  const n = Math.max(1, photoCount);

  // Solve vertical FOV cleanly so wide banners don't suffer severe horizontal fisheye
  // and narrow vertical banners retain enough vertical breathing room.
  let fovDeg = 42;
  if (layoutGroup === 'wide_banner') {
    // aspect 2.0 -> ~34 deg, aspect 4.0 -> ~27 deg
    fovDeg = clamp(40 - (aspect - 1.78) * 5.8, 25, 36);
  } else if (layoutGroup === 'landscape') {
    fovDeg = clamp(44 - (aspect - 1.25) * 3.5, 38, 45);
  } else if (layoutGroup === 'square') {
    fovDeg = 46;
  } else if (layoutGroup === 'portrait') {
    fovDeg = 52;
  } else {
    // vertical_banner (e.g. 400x1200)
    fovDeg = clamp(54 + (0.58 - aspect) * 14, 52, 60);
  }

  const nominalDist = 6.0;
  const halfHAtNominal = nominalDist * Math.tan((fovDeg * Math.PI) / 360);
  const halfWAtNominal = halfHAtNominal * aspect;

  // Baseline 16:9 has halfW ~= 4.09, halfH ~= 2.30, area ~= 37.6
  // Card visual scale adapts so cards fill an appropriate fraction of the smaller frustum axis
  // while never overflowing the narrow axis.
  const minHalf = Math.min(halfWAtNominal, halfHAtNominal);
  let cardScaleFactor = clamp(minHalf / 2.25, 0.56, 1.18);
  if (layoutGroup === 'wide_banner') {
    // On wide banners (e.g. 4:1, halfH ~ 1.46), keep cards bold relative to vertical height
    cardScaleFactor = clamp(halfHAtNominal / 1.85, 0.62, 0.96);
  } else if (layoutGroup === 'vertical_banner') {
    cardScaleFactor = clamp(halfWAtNominal / 1.55, 0.58, 0.92);
  }

  // Simultaneous visible photo count along main visual axis
  const densityBoost = clamp(config.photoDensity ?? 1, 0.5, 1.8);
  let simultaneousCount = 3;
  if (layoutGroup === 'wide_banner') {
    simultaneousCount = Math.min(n, Math.max(3, Math.round((aspect * 1.45) * Math.sqrt(densityBoost))));
  } else if (layoutGroup === 'landscape') {
    simultaneousCount = Math.min(n, Math.max(2, Math.round(3 * Math.sqrt(densityBoost))));
  } else if (layoutGroup === 'square') {
    simultaneousCount = Math.min(n, Math.max(2, Math.round(2.5 * Math.sqrt(densityBoost))));
  } else {
    simultaneousCount = Math.min(n, Math.max(2, Math.round(2.2 * Math.sqrt(densityBoost))));
  }

  // Adaptive grid columns/rows for wall & grid layouts
  let preferredCols = 3;
  let preferredRows = 2;
  if (layoutGroup === 'wide_banner') {
    // Ultra-wide banner prefers horizontal ribbon (1 row for <=6 or >=3.0 aspect, else 2 compact rows)
    preferredRows = aspect >= 2.8 || n <= 6 ? 1 : 2;
    preferredCols = Math.max(1, Math.ceil(n / preferredRows));
  } else if (layoutGroup === 'landscape') {
    preferredRows = n <= 5 ? 1 : n <= 12 ? 2 : 3;
    preferredCols = Math.max(1, Math.ceil(n / preferredRows));
  } else if (layoutGroup === 'square') {
    preferredCols = Math.max(2, Math.ceil(Math.sqrt(n * 1.05)));
    preferredRows = Math.max(1, Math.ceil(n / preferredCols));
  } else if (layoutGroup === 'portrait') {
    preferredCols = n <= 6 ? 2 : 3;
    preferredRows = Math.max(1, Math.ceil(n / preferredCols));
  } else {
    // vertical_banner: vertical cascade stack (1 or 2 columns max)
    preferredCols = n <= 5 || aspect < 0.45 ? 1 : 2;
    preferredRows = Math.max(1, Math.ceil(n / preferredCols));
  }

  const spreadXScale =
    layoutGroup === 'wide_banner'
      ? clamp(aspect / 1.78, 1.15, 2.25)
      : layoutGroup === 'landscape'
      ? 1.0
      : layoutGroup === 'square'
      ? 0.82
      : clamp(aspect / 1.25, 0.46, 0.75);

  const spreadYScale =
    layoutGroup === 'wide_banner'
      ? clamp(1.45 / Math.sqrt(aspect), 0.56, 0.82)
      : layoutGroup === 'landscape'
      ? 1.0
      : layoutGroup === 'square'
      ? 1.05
      : clamp(1.15 / Math.max(0.4, aspect), 1.15, 1.55);

  const camDistScale =
    layoutGroup === 'wide_banner'
      ? clamp(0.86 + (aspect - 2.0) * 0.04, 0.84, 1.04)
      : layoutGroup === 'landscape'
      ? 1.0
      : layoutGroup === 'square'
      ? 1.08
      : clamp(1.18 + (0.65 - aspect) * 0.45, 1.15, 1.48);

  const zone = resolveOverlayZoneBias(config.overlayZoneMode || 'full');

  const safeReserve = config.safeAreaEnabled
    ? clamp(1 - (config.safeAreaMarginPct ?? 6) * 0.015, 0.72, 0.96)
    : 1.0;

  const brandScaleFactor =
    (layoutGroup === 'wide_banner'
      ? clamp(halfHAtNominal / 2.15, 0.58, 0.88)
      : layoutGroup === 'vertical_banner'
      ? clamp(halfWAtNominal / 1.85, 0.54, 0.76)
      : layoutGroup === 'portrait'
      ? 0.74
      : layoutGroup === 'square'
      ? 0.88
      : 1.0) * safeReserve;

  const brandTextWidthRatio =
    layoutGroup === 'wide_banner'
      ? 0.44
      : layoutGroup === 'vertical_banner' || layoutGroup === 'portrait'
      ? 0.82
      : 0.68;

  return {
    canvasWidth: w,
    canvasHeight: h,
    aspect,
    layoutGroup,
    fovDeg,
    nominalDist,
    halfWAtNominal,
    halfHAtNominal,
    cardScaleFactor,
    simultaneousCount,
    preferredCols,
    preferredRows,
    spreadXScale,
    spreadYScale,
    camDistScale,
    brandTextWidthRatio,
    brandScaleFactor,
    zoneBiasX: zone.biasX,
    zoneBiasY: zone.biasY,
    compactVerticalArchitecture: layoutGroup === 'wide_banner',
    architectureWidthScale: clamp(halfWAtNominal / 4.05, 0.52, 2.2),
    architectureHeightScale: clamp(halfHAtNominal / 2.3, 0.55, 1.35),
  };
}

/**
 * Evaluates real-time Safe Area warnings for Text, Logo, Media cards, and extreme ratios.
 * Displayed cleanly in Preview when Safe Area inspection or edge risks are present.
 */
export function evaluateSafeAreaWarnings(
  config: Gallery3DConfig,
  templateId: AnyGalleryTemplateId,
  canvasWidth: number,
  canvasHeight: number
): SafeAreaWarning[] {
  const warnings: SafeAreaWarning[] = [];
  const metrics = computeAdaptiveCompositionMetrics(canvasWidth, canvasHeight, 8, config);
  const marginPct = clamp(config.safeAreaMarginPct ?? 6, 2, 15);
  const safeLimitNorm = 1 - (marginPct * 2) / 100; // e.g., 6% margin -> 88% usable span

  // 1. Check Text placement & size against Safe Area
  if (config.textEnabled && (config.textTitle.trim() || config.textSubtitle.trim())) {
    const tScale = config.textScale ?? 1;
    const tx = Math.abs(config.textOffsetX ?? 0);
    const ty = Math.abs(config.textOffsetY ?? 0);

    // Approximate normalized horizontal/vertical edge usage
    const estTextHalfW = (0.32 * tScale * (metrics.layoutGroup === 'wide_banner' ? 0.8 : 1.0));
    const estTextX = tx / Math.max(2.2, metrics.halfWAtNominal);
    const estTextY =
      (metrics.layoutGroup === 'wide_banner' ? 0.55 : 0.62) +
      ty / Math.max(1.4, metrics.halfHAtNominal);

    if (estTextX + estTextHalfW > safeLimitNorm * 0.98 || estTextY > safeLimitNorm * 0.98) {
      warnings.push({
        id: 'safe_text_edge',
        severity: 'warning',
        target: 'text',
        message: `Chữ 3D đang sát vùng lề an toàn (${marginPct}%): nên giảm Offset X/Y hoặc giảm Kích thước Text.`,
      });
    } else if (metrics.layoutGroup === 'wide_banner' && tScale > 1.35) {
      warnings.push({
        id: 'safe_text_wide_scale',
        severity: 'warning',
        target: 'text',
        message: `Banner siêu rộng có chiều cao hẹp (${canvasHeight}px): Text Scale ${tScale.toFixed(2)}× có thể chạm mép trên/dưới.`,
      });
    }
  }

  // 2. Check Logo placement & size against Safe Area
  if (config.logoEnabled) {
    const lScale = config.logoScale ?? 1;
    const lx = Math.abs(config.logoOffsetX ?? 0);
    const ly = Math.abs(config.logoOffsetY ?? 0);
    const estLogoX = (metrics.layoutGroup === 'wide_banner' ? 0.55 : 0.48) + lx / Math.max(2.2, metrics.halfWAtNominal);
    const estLogoY = (metrics.layoutGroup === 'wide_banner' ? 0.45 : 0.66) + ly / Math.max(1.4, metrics.halfHAtNominal);
    if (estLogoX + 0.14 * lScale > safeLimitNorm || estLogoY + 0.14 * lScale > safeLimitNorm) {
      warnings.push({
        id: 'safe_logo_edge',
        severity: 'warning',
        target: 'logo',
        message: `Logo thương hiệu tiến sát vùng biên Safe Area (${marginPct}%): hãy chỉnh lại Offset hoặc thu nhẹ Logo.`,
      });
    }
  }

  // 3. Check Photo Scale vs Extreme Canvas
  if (config.photoScale > 1.38 && (metrics.layoutGroup === 'wide_banner' || metrics.layoutGroup === 'vertical_banner')) {
    warnings.push({
      id: 'safe_media_oversize',
      severity: 'warning',
      target: 'media',
      message: `Kích thước khung ảnh (${config.photoScale.toFixed(2)}×) hơi lớn so với cạnh hẹp của banner (${Math.min(canvasWidth, canvasHeight)}px).`,
    });
  }

  // 4. Overlay zone helpful info when using Montage vs 3D
  if (config.overlayZoneMode !== 'full' && templateId.startsWith('M')) {
    const zInfo = resolveOverlayZoneBias(config.overlayZoneMode);
    warnings.push({
      id: 'overlay_zone_info',
      severity: 'info',
      target: 'media',
      message: `${zInfo.label}: đã tự động dịch chuyển khung trình diễn chính và brand overlay.`,
    });
  }

  return warnings;
}
