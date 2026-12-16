import { TransitionType } from '../../types/studio';
import {
  CinematicScriptTemplate,
  SCRIPT_THEMES,
  ScriptAspectRatio,
  ScriptEditingStyle,
  ScriptSceneTransition,
  ScriptTheme,
} from '../../types/scriptLibrary';
import {
  TemplateCategory,
  TemplateComponent,
  VideoTemplateDefinition,
} from '../../types/template';
import { getResolutionForAspectRatio, roundTime } from '../../utils/timecode';
import { BRAND_SCRIPTS } from './brandScripts';
import { PEOPLE_SCRIPTS } from './peopleScripts';
import { PRODUCT_SCRIPTS } from './productScripts';

const BASE_SCRIPTS: CinematicScriptTemplate[] = [
  ...BRAND_SCRIPTS,
  ...PRODUCT_SCRIPTS,
  ...PEOPLE_SCRIPTS,
];

const SCRIPTS_45: CinematicScriptTemplate[] = BASE_SCRIPTS.filter(
  (s) => s.aspectRatio === '9:16'
).map((s) => ({
  ...s,
  id: s.id.replace('_916_', '_45_'),
  code: s.code.replace('-916-', '-45-'),
  aspectRatio: '4:5',
  goal: s.goal.replace(/TikTok\/Reels/gi, 'Facebook/Instagram Feed 4:5'),
}));

export const ALL_CINEMATIC_SCRIPTS: CinematicScriptTemplate[] = [
  ...BASE_SCRIPTS,
  ...SCRIPTS_45,
];

export function getScriptsByThemeAndFormat(
  theme: ScriptTheme,
  aspectRatio: ScriptAspectRatio
): CinematicScriptTemplate[] {
  return ALL_CINEMATIC_SCRIPTS.filter(
    (s) => s.theme === theme && s.aspectRatio === aspectRatio
  );
}

export function findCinematicScriptById(id: string): CinematicScriptTemplate | undefined {
  return ALL_CINEMATIC_SCRIPTS.find((s) => s.id === id);
}

export function findCinematicScriptByTemplateId(
  templateId: string
): CinematicScriptTemplate | undefined {
  if (!templateId.startsWith('tpl_')) return undefined;
  return findCinematicScriptById(templateId.slice(4));
}

function escapeXml(str: string): string {
  return str.replace(/[<>&"']/g, (ch) => {
    switch (ch) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case '"':
        return '&quot;';
      case "'":
        return '&apos;';
      default:
        return ch;
    }
  });
}

function getEditingStyleMotifSvg(
  style: ScriptEditingStyle,
  fx: number,
  fy: number,
  fw: number,
  fh: number,
  accent: string
): string {
  const cx = Math.round(fx + fw / 2);
  const cy = Math.round(fy + fh / 2);

  switch (style) {
    case 'FAST CUT': {
      // Dynamic slash cuts + high-frequency cut bars
      const bars = [18, 28, 14, 34, 22, 30, 16, 26];
      const step = Math.max(8, Math.floor((fw - 28) / bars.length));
      return `
        <line x1="${fx + 14}" y1="${cy + 10}" x2="${fx + fw - 14}" y2="${cy - 18}" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="6 4"/>
        ${bars
          .map((bh, i) => {
            const x = fx + 14 + i * step;
            return `<rect x="${x}" y="${fy + fh - 16 - Math.round(bh * 0.45)}" width="${Math.max(4, step - 4)}" height="${Math.round(bh * 0.45)}" rx="1.5" fill="${accent}" fill-opacity="${i % 2 === 0 ? '0.85' : '0.45'}"/>`;
          })
          .join('')}
      `;
    }
    case 'CINEMATIC SLOW': {
      // Golden ratio horizontal letterbox feel + smooth bezier wave
      return `
        <path d="M ${fx + 14} ${cy + 6} C ${fx + Math.round(fw * 0.35)} ${cy - 22}, ${fx + Math.round(fw * 0.65)} ${cy + 24}, ${fx + fw - 14} ${cy - 8}" fill="none" stroke="${accent}" stroke-width="2" stroke-opacity="0.75"/>
        <circle cx="${cx}" cy="${cy - 1}" r="4" fill="${accent}" fill-opacity="0.9"/>
        <line x1="${fx + 14}" y1="${fy + fh - 20}" x2="${fx + fw - 14}" y2="${fy + fh - 20}" stroke="${accent}" stroke-opacity="0.35" stroke-width="1"/>
      `;
    }
    case 'STORYTELLING': {
      // Three-act narrative arc nodes connected gently
      const x1 = fx + 20;
      const x2 = cx;
      const x3 = fx + fw - 20;
      const y1 = cy + 12;
      const y2 = cy - 14;
      const y3 = cy + 2;
      return `
        <path d="M ${x1} ${y1} Q ${Math.round((x1 + x2) / 2)} ${y2 - 8} ${x2} ${y2} T ${x3} ${y3}" fill="none" stroke="${accent}" stroke-width="1.8" stroke-opacity="0.75"/>
        <circle cx="${x1}" cy="${y1}" r="3.5" fill="${accent}"/>
        <circle cx="${x2}" cy="${y2}" r="4.5" fill="${accent}"/>
        <circle cx="${x3}" cy="${y3}" r="3.5" fill="${accent}"/>
      `;
    }
    case 'DYNAMIC RHYTHM': {
      // Alternating fast/slow pulse segments along timeline track
      const widths = [12, 28, 10, 32, 14, 24];
      let cursor = fx + 14;
      const trackY = fy + fh - 24;
      return `
        <polyline points="${fx + 14},${cy + 6} ${fx + Math.round(fw * 0.32)},${cy - 14} ${fx + Math.round(fw * 0.5)},${cy + 10} ${fx + Math.round(fw * 0.72)},${cy - 16} ${fx + fw - 14},${cy - 2}" fill="none" stroke="${accent}" stroke-width="1.8" stroke-opacity="0.75"/>
        ${widths
          .map((w, idx) => {
            if (cursor + w > fx + fw - 12) return '';
            const rect = `<rect x="${cursor}" y="${trackY}" width="${w}" height="6" rx="2" fill="${accent}" fill-opacity="${idx % 2 === 0 ? '0.9' : '0.45'}"/>`;
            cursor += w + 4;
            return rect;
          })
          .join('')}
      `;
    }
    case 'PREMIUM COMMERCIAL': {
      // Anamorphic double rule-of-thirds + prestige center reticle
      return `
        <line x1="${fx + Math.round(fw / 3)}" y1="${fy + 30}" x2="${fx + Math.round(fw / 3)}" y2="${fy + fh - 28}" stroke="${accent}" stroke-opacity="0.22" stroke-width="1"/>
        <line x1="${fx + Math.round((fw * 2) / 3)}" y1="${fy + 30}" x2="${fx + Math.round((fw * 2) / 3)}" y2="${fy + fh - 28}" stroke="${accent}" stroke-opacity="0.22" stroke-width="1"/>
        <rect x="${cx - 18}" y="${cy - 12}" width="36" height="24" rx="4" fill="none" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5"/>
        <circle cx="${cx}" cy="${cy}" r="3" fill="${accent}"/>
      `;
    }
  }
}

export function makeScriptStyleThumbDataUrl(script: CinematicScriptTemplate): string {
  const w = 480;
  const h = 270;

  let fw = 360;
  let fh = 202;
  if (script.aspectRatio === '9:16') {
    fw = 124;
    fh = 220;
  } else if (script.aspectRatio === '4:5') {
    fw = 176;
    fh = 220;
  } else if (script.aspectRatio === '1:1') {
    fw = 212;
    fh = 212;
  }

  const fx = Math.round((w - fw) / 2);
  const fy = Math.round((h - fh) / 2);
  const accent = script.accentColor || '#D4A359';
  const themeObj = SCRIPT_THEMES.find((t) => t.id === script.theme);
  const themeLabel = escapeXml((themeObj?.enLabel || 'SCRIPT').toUpperCase());
  const code = escapeXml(script.code);
  const ratio = escapeXml(script.aspectRatio);
  const styleLabel = escapeXml(script.editingStyle);

  // Corner viewfinder brackets
  const bLen = 10;
  const corners = `
    <path d="M ${fx + 8} ${fy + 8 + bLen} L ${fx + 8} ${fy + 8} L ${fx + 8 + bLen} ${fy + 8}" fill="none" stroke="${accent}" stroke-width="1.6"/>
    <path d="M ${fx + fw - 8 - bLen} ${fy + 8} L ${fx + fw - 8} ${fy + 8} L ${fx + fw - 8} ${fy + 8 + bLen}" fill="none" stroke="${accent}" stroke-width="1.6"/>
    <path d="M ${fx + 8} ${fy + fh - 8 - bLen} L ${fx + 8} ${fy + fh - 8} L ${fx + 8 + bLen} ${fy + fh - 8}" fill="none" stroke="${accent}" stroke-width="1.6"/>
    <path d="M ${fx + fw - 8 - bLen} ${fy + fh - 8} L ${fx + fw - 8} ${fy + fh - 8} L ${fx + fw - 8} ${fy + fh - 8 - bLen}" fill="none" stroke="${accent}" stroke-width="1.6"/>
  `;

  const motif = getEditingStyleMotifSvg(script.editingStyle, fx, fy, fw, fh, accent);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="gbg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0E1015"/>
        <stop offset="100%" stop-color="#171B23"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="45%" r="55%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#gbg)"/>
    <rect width="${w}" height="${h}" fill="url(#glow)"/>
    <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="12" fill="#0B0C0E" stroke="${accent}" stroke-opacity="0.5" stroke-width="1.5"/>
    ${corners}
    <text x="${fx + 16}" y="${fy + 25}" font-family="monospace" font-size="10" font-weight="700" fill="${accent}">${code}</text>
    <text x="${fx + fw - 16}" y="${fy + 25}" text-anchor="end" font-family="monospace" font-size="10" fill="#9CA3AF">${ratio}</text>
    <text x="${fx + Math.round(fw / 2)}" y="${fy + 46}" text-anchor="middle" font-family="sans-serif" font-size="${script.aspectRatio === '9:16' ? 9 : 11}" font-weight="700" letter-spacing="1.2" fill="#E5E7EB">${styleLabel}</text>
    <text x="${fx + Math.round(fw / 2)}" y="${fy + 61}" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#6B7280">${themeLabel}</text>
    ${motif}
    <text x="${fx + 16}" y="${fy + fh - 12}" font-family="monospace" font-size="9" fill="#9CA3AF">${script.totalDuration}s · ${script.sceneCount} CẢNH</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function mapSceneTransitionToStudio(transition: ScriptSceneTransition): TransitionType {
  switch (transition) {
    case 'Fade':
      return 'fade';
    case 'Dissolve':
      return 'dissolve';
    case 'Wipe':
      return 'wipe_left';
    case 'Slide':
      return 'slide_left';
    case 'Cut':
    default:
      return 'none';
  }
}

function mapThemeToTemplateCategory(theme: ScriptTheme): TemplateCategory {
  switch (theme) {
    case 'brand':
      return 'brand';
    case 'product':
      return 'product';
    case 'people':
      return 'corporate';
  }
}

export function scriptTemplateToVideoTemplate(
  script: CinematicScriptTemplate
): VideoTemplateDefinition {
  const resolution = getResolutionForAspectRatio(script.aspectRatio);
  const isVert = script.aspectRatio === '9:16' || script.aspectRatio === '4:5';
  const isFourFive = script.aspectRatio === '4:5';
  const isSquare = script.aspectRatio === '1:1';

  const components: TemplateComponent[] = [];
  let cursor = 0;

  script.scenes.forEach((scene, idx) => {
    const startTime = roundTime(cursor);
    const transitionIn = mapSceneTransitionToStudio(scene.transition);
    const speed = scene.isSlowMotion ? 0.5 : 1;

    components.push({
      id: `script_${script.id}_slot_${scene.sceneNumber}`,
      kind: 'video_slot',
      name: `Cảnh ${scene.sceneNumber}: ${scene.visualContent.slice(0, 44)}${
        scene.visualContent.length > 44 ? '…' : ''
      }`,
      slotHint: `${scene.shotSize} · ${scene.cameraAngle} · ${scene.cameraMovement} — ${scene.filmingNote}${
        scene.voiceOver ? ` | Thoại gợi ý: "${scene.voiceOver}"` : ''
      }`,
      slotOrder: idx + 1,
      startTime,
      duration: scene.duration,
      trackId: 'track_video',
      layerOrder: 1,
      transitionIn,
      transitionDuration: transitionIn === 'none' ? 0 : 0.45,
      fadeIn: idx === 0 ? 0.3 : 0,
      fadeOut: idx === script.scenes.length - 1 ? 0.4 : 0,
      locked: false,
      replaceable: true,
      permission: 'replaceable',
      fit: 'cover',
      speed,
      allowOriginalAudio: false,
      replaceableRules: {
        allowedMedia: 'both',
        minDuration: Math.max(1, Math.min(2, scene.duration * 0.5)),
        maxDuration: Math.max(30, scene.duration * 3),
        requiredAspectRatio: script.aspectRatio,
        allowCrop: true,
        allowTrim: true,
        allowOriginalAudio: true,
        allowMultiFootage: false,
      },
    });

    if (scene.onScreenText) {
      const textStart = roundTime(startTime + 0.35);
      const textDuration = roundTime(Math.max(1.5, scene.duration - 0.7));
      components.push({
        id: `script_${script.id}_txt_${scene.sceneNumber}`,
        kind: 'text',
        name: `Chữ cảnh ${scene.sceneNumber}`,
        startTime: textStart,
        duration: textDuration,
        trackId: 'track_text',
        layerOrder: 3,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: 0.25,
        fadeOut: 0.25,
        locked: false,
        replaceable: true,
        permission: 'editable',
        textConfig: {
          text: scene.onScreenText,
          fontFamily: 'Be Vietnam Pro',
          fontSize: isFourFive ? 33 : isVert ? 34 : isSquare ? 32 : 34,
          fontWeight: '700',
          color: '#F5F5F7',
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0.72,
          textAlign: 'center',
          x: 50,
          y: isFourFive ? 81 : isVert ? 78 : isSquare ? 82 : 84,
          maxWidthPercent: isVert ? 86 : 80,
          opacity: 1,
        },
      });
    }

    cursor += scene.duration;
  });

  const totalDuration = roundTime(cursor);

  // Subtle locked Brand Watermark overlay
  components.push({
    id: `script_${script.id}_watermark`,
    kind: 'overlay',
    name: 'Logo thương hiệu',
    startTime: 0,
    duration: totalDuration,
    trackId: 'track_overlay',
    layerOrder: 2,
    transitionIn: 'none',
    transitionDuration: 0,
    fadeIn: 0.3,
    fadeOut: 0.3,
    locked: true,
    replaceable: false,
    permission: 'locked',
    overlayConfig: {
      isBrandLogo: true,
      x: isFourFive ? 84 : isVert ? 82 : 88,
      y: isFourFive ? 9.5 : isVert ? 9 : 10,
      scale: isFourFive ? 21 : isVert ? 24 : 18,
      opacity: 0.9,
    },
  });

  // Locked background music track across full script duration
  components.push({
    id: `script_${script.id}_bgm`,
    kind: 'audio',
    name: `Nhạc nền (${script.editingStyle})`,
    startTime: 0,
    duration: totalDuration,
    trackId: 'track_audio',
    layerOrder: 0,
    transitionIn: 'none',
    transitionDuration: 0,
    fadeIn: 0.6,
    fadeOut: 1.0,
    locked: true,
    replaceable: false,
    permission: 'locked',
    audioConfig: {
      useAmbientPreset: true,
      volume: 0.4,
      muted: false,
    },
  });

  return {
    id: `tpl_${script.id}`,
    templateCode: script.code,
    name: script.name,
    category: mapThemeToTemplateCategory(script.theme),
    description: script.concept,
    aspectRatio: script.aspectRatio,
    fps: 30,
    resolution,
    totalDuration,
    thumbnailDataUrl: makeScriptStyleThumbDataUrl(script),
    isBuiltIn: true,
    status: 'published',
    version: 1,
    createdAt: 1740000000000,
    updatedAt: 1740000000000,
    logoEnabled: true,
    watermark: {
      enabled: true,
      x: isFourFive ? 84 : isVert ? 82 : 88,
      y: isFourFive ? 9.5 : isVert ? 9 : 10,
      scale: isFourFive ? 21 : isVert ? 24 : 18,
      opacity: 0.9,
    },
    introOutro: {
      useSharedIntro: false,
      useSharedOutro: false,
    },
    components,
  };
}
