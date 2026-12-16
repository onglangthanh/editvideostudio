import { AspectRatio } from './studio';

export type ScriptTheme = 'brand' | 'product' | 'people';

export type ScriptAspectRatio = AspectRatio; // '9:16' | '4:5' | '1:1' | '16:9'

export type ScriptEditingStyle =
  | 'FAST CUT'
  | 'CINEMATIC SLOW'
  | 'STORYTELLING'
  | 'DYNAMIC RHYTHM'
  | 'PREMIUM COMMERCIAL';

export type ScriptPace = 'Chậm' | 'Vừa' | 'Nhanh' | 'Biến thiên';

export type ScriptShotSize =
  | 'Toàn cảnh (Wide Shot)'
  | 'Trung toàn (Medium Wide Shot)'
  | 'Trung cảnh (Medium Shot)'
  | 'Trung cận (Medium Close-up)'
  | 'Cận cảnh (Close-up)'
  | 'Đặc tả (Extreme Close-up)';

export type ScriptCameraAngle =
  | 'Góc ngang tầm mắt (Eye Level)'
  | 'Góc thấp (Low Angle)'
  | 'Góc cao (High Angle)'
  | 'Góc từ trên xuống (Top Shot)'
  | 'Góc nghiêng (Dutch Angle)';

export type ScriptCameraMovement =
  | 'Máy tĩnh (Static)'
  | 'Lia ngang (Pan)'
  | 'Lia dọc (Tilt)'
  | 'Tiến máy (Push In)'
  | 'Lùi máy (Pull Out)'
  | 'Di chuyển theo chủ thể (Tracking)'
  | 'Máy cầm tay (Handheld)'
  | 'Máy quay chậm (Slow Motion)';

export type ScriptSceneTransition =
  | 'Cut'
  | 'Dissolve'
  | 'Fade'
  | 'Wipe'
  | 'Slide';

export interface ScriptScene {
  sceneNumber: number;
  duration: number;
  visualContent: string;
  shotSize: ScriptShotSize;
  cameraAngle: ScriptCameraAngle;
  cameraMovement: ScriptCameraMovement;
  filmingNote: string;
  onScreenText?: string;
  voiceOver?: string;
  audioHint: string;
  transition: ScriptSceneTransition;
  isSlowMotion?: boolean;
}

export interface CinematicScriptTemplate {
  id: string;
  code: string;
  name: string;
  theme: ScriptTheme;
  aspectRatio: ScriptAspectRatio;
  totalDuration: number;
  sceneCount: number;
  editingStyle: ScriptEditingStyle;
  pace: ScriptPace;
  mood: string;
  goal: string;
  concept: string;
  accentColor: string;
  scenes: ScriptScene[];
}

export const SCRIPT_THEMES: Array<{
  id: ScriptTheme;
  label: string;
  enLabel: string;
  shortDesc: string;
}> = [
  {
    id: 'brand',
    label: 'Thương hiệu',
    enLabel: 'BRAND',
    shortDesc: 'Quy mô, nhận diện & uy tín doanh nghiệp',
  },
  {
    id: 'product',
    label: 'Sản phẩm',
    enLabel: 'PRODUCT',
    shortDesc: 'Thiết kế, chất liệu, công dụng & thẩm mỹ',
  },
  {
    id: 'people',
    label: 'Con người',
    enLabel: 'PEOPLE',
    shortDesc: 'Đội ngũ, lãnh đạo & văn hóa làm việc',
  },
];

export const SCRIPT_FORMATS: Array<{
  id: ScriptAspectRatio;
  label: string;
  ratioText: string;
  platforms: string;
}> = [
  {
    id: '9:16',
    label: 'Dọc',
    ratioText: '9:16',
    platforms: 'TikTok · Reels · Shorts',
  },
  {
    id: '4:5',
    label: 'Chân dung Feed',
    ratioText: '4:5',
    platforms: 'Facebook · Instagram Feed',
  },
  {
    id: '1:1',
    label: 'Vuông',
    ratioText: '1:1',
    platforms: 'Social · Facebook · Instagram',
  },
  {
    id: '16:9',
    label: 'Ngang',
    ratioText: '16:9',
    platforms: 'Website · YouTube · Phim DN',
  },
];
