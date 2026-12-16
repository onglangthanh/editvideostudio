import { MotionTextFieldConfig } from '../types';

export type CardClipShape = 'rect' | 'circle' | 'arch' | 'pill' | 'chamfer' | 'diamond';

export interface EvaluatedPhotoCard {
  photoIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDeg: number;
  scale: number;
  opacity: number;
  zIndex: number;
  innerZoom: number;
  innerPanX: number;
  innerPanY: number;
  clipProgress: number; // 0..1 default left-to-right wipe
  clipRectNorm?: { x: number; y: number; w: number; h: number };
  clipPolyNorm?: Array<[number, number]>;
  clipCircleNorm?: number;
  clipShape?: CardClipShape;
  perspectiveSkew?: {
    heightRatioLeft: number;
    heightRatioRight: number;
    brightness: number;
  };
  reflectionAlpha?: number;
  overlayMode?: 'normal' | 'polaroid_numbered' | 'film35mm' | 'blueprint_cad';
  overlayLabel?: string;
  layerGroup?: 'normal' | 'above_back_typo';
  tilt3DX: number;
  tilt3DY: number;
}

export interface EvaluatedTextBlock {
  field: MotionTextFieldConfig;
  text: string;
  x: number;
  y: number;
  maxWidth: number;
  align: 'left' | 'center' | 'right';
  fontSizePx: number;
  opacity: number;
  translateY: number;
  revealProgress: number;
  pillBackground?: string;
  outlineOnly?: boolean;
  rotationDeg?: number;
  letterSpacingPx?: number;
}

export type SceneOverlayElement =
  | {
      kind: 'swiss_grid';
      rows: number;
      cols: number;
      activeNumber: string;
      numberCell: { row: number; col: number };
      color: string;
      accentColor: string;
      opacity: number;
    }
  | {
      kind: 'neon_rings';
      cx: number;
      cy: number;
      maxRadius: number;
      pulse: number;
      color: string;
    }
  | {
      kind: 'lower_third';
      y: number;
      h: number;
      progress: number;
      tag: string;
      title: string;
      subtitle: string;
      bgColor: string;
      accentColor: string;
      textColor: string;
    }
  | {
      kind: 'stamp_seal';
      x: number;
      y: number;
      radius: number;
      scale: number;
      rotationDeg: number;
      opacity: number;
      label: string;
      color: string;
    }
  | {
      kind: 'diagonal_beam';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      width: number;
      color: string;
      opacity: number;
    }
  | {
      kind: 'metric_bars';
      x: number;
      y: number;
      w: number;
      h: number;
      items: Array<{ label: string; value: number; display: string }>;
      accentColor: string;
      textColor: string;
      bgColor: string;
    }
  | {
      kind: 'quote_marks';
      x: number;
      y: number;
      spread: number;
      size: number;
      color: string;
      opacity: number;
    }
  | {
      kind: 'cad_ruler';
      scanYNorm: number;
      photoBox: { x: number; y: number; w: number; h: number };
      dimLabel: string;
      color: string;
      opacity: number;
    }
  | {
      kind: 'chapter_card';
      numberText: string;
      titleText: string;
      progress: number;
      bgColor: string;
      textColor: string;
      accentColor: string;
      slideDir: 1 | -1;
    }
  | {
      kind: 'pop_badge';
      x: number;
      y: number;
      radius: number;
      rotationDeg: number;
      scale: number;
      label: string;
      bgColor: string;
      textColor: string;
    }
  | {
      kind: 'bauhaus_shape';
      shape: 'circle' | 'rect' | 'pill';
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      opacity: number;
    }
  | {
      kind: 'anchor_line';
      x: number;
      y: number;
      w: number;
      thickness: number;
      progress: number;
      color: string;
    }
  | {
      kind: 'poster_typo_layer';
      layer: 'back' | 'front';
      rows: Array<{
        text: string;
        y: number;
        offsetX: number;
        outline: boolean;
        opacity: number;
      }>;
      fontSizePx: number;
      color: string;
      accentColor: string;
    }
  | {
      kind: 'before_after_slider';
      box: { x: number; y: number; w: number; h: number };
      splitNorm: number;
      accentColor: string;
      textColor: string;
      leftLabel: string;
      rightLabel: string;
    }
  | {
      kind: 'curtain_panels';
      openness: number;
      orientation: 'horizontal' | 'vertical';
      color: string;
      accentColor: string;
    }
  | {
      kind: 'timeline_axis';
      horizontal: boolean;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      nodes: Array<{ pos: number; label: string; active: boolean; reached: boolean }>;
      activeProgress: number;
      accentColor: string;
      textColor: string;
    }
  | {
      kind: 'pitch_panel';
      x: number;
      y: number;
      w: number;
      h: number;
      items: string[];
      activeIdx: number;
      accentColor: string;
      textColor: string;
      bgColor: string;
    }
  | {
      kind: 'finale_lockup';
      progress: number;
      headline: string;
      subtitle: string;
      cta: string;
      bgColor: string;
      accentColor: string;
      textColor: string;
    }
  | {
      kind: 'number_counter';
      x: number;
      y: number;
      text: string;
      fontSizePx: number;
      color: string;
      opacity: number;
    }
  | {
      kind: 'reel_hud';
      recText: string;
      progress: number;
      accentColor: string;
      textColor: string;
    }
  | {
      kind: 'vertical_rail';
      x: number;
      y: number;
      h: number;
      current: number;
      total: number;
      progress: number;
      accentColor: string;
      textColor: string;
    }
  | {
      kind: 'wheel_dial';
      cx: number;
      cy: number;
      radius: number;
      angleOffset: number;
      accentColor: string;
      opacity: number;
    }
  | {
      kind: 'shelf_rules';
      linesY: number[];
      color: string;
      opacity: number;
    }
  | {
      kind: 'bento_text_box';
      x: number;
      y: number;
      w: number;
      h: number;
      bgColor: string;
      accentColor: string;
      textColor: string;
      opacity: number;
      radius: number;
    }
  | {
      kind: 'color_wipe_bar';
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      opacity: number;
    };

export interface EvaluatedMotionScene {
  width: number;
  height: number;
  timeSec: number;
  durationSec: number;
  normalizedTime: number;
  activeSlideIndex: number;
  slideProgress: number;
  cards: EvaluatedPhotoCard[];
  texts: EvaluatedTextBlock[];
  overlays: SceneOverlayElement[];
  splitDividerProgress: number;
  curtainProgress: number;
  invertPalette?: boolean;
  solidBgOverride?: string;
  skipDefaultScrim?: boolean;
  suppressDefaultGraphics?: boolean;
  shake?: { x: number; y: number };
  hideLogo?: boolean;
  centerOutroLogo?: { scale: number; opacity: number };
}
