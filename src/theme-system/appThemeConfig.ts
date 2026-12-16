export type AppThemeMode = 'dark' | 'light' | 'custom';

export interface AppThemeColors {
  bg: string;
  headerBg: string;
  sidebarBg: string;
  surface: string;
  panel: string;
  border: string;
  accent: string;
  accentHover: string;
  accentText: string;
  text: string;
  muted: string;
}

export interface AppThemeFonts {
  display: string;
  body: string;
  mono: string;
}

export interface AppThemeConfig {
  id: string;
  name: string;
  mode: AppThemeMode;
  paletteSwatches: string[];
  colors: AppThemeColors;
  fonts: AppThemeFonts;
  updatedAt: number;
}

export const DEFAULT_APP_THEME_CONFIG: AppThemeConfig = {
  id: 'thien_linh_gold',
  name: 'Thiện Linh Gold Dark',
  mode: 'dark',
  paletteSwatches: ['#0B0C0E', '#111317', '#14161B', '#1B1E25', '#2A2E38', '#D4A359', '#E2B874', '#F5F5F7', '#9CA3AF'],
  colors: {
    bg: '#0B0C0E',
    headerBg: '#111317',
    sidebarBg: '#14161B',
    surface: '#14161B',
    panel: '#1B1E25',
    border: '#2A2E38',
    accent: '#D4A359',
    accentHover: '#E2B874',
    accentText: '#0B0C0E',
    text: '#F5F5F7',
    muted: '#9CA3AF',
  },
  fonts: {
    display: 'Plus Jakarta Sans',
    body: 'Be Vietnam Pro',
    mono: 'JetBrains Mono',
  },
  updatedAt: 0,
};

export const APP_THEME_PRESETS: AppThemeConfig[] = [
  DEFAULT_APP_THEME_CONFIG,
  {
    id: 'emerald_plywood',
    name: 'Emerald Plywood Studio',
    mode: 'dark',
    paletteSwatches: ['#08100D', '#0D1713', '#111F1A', '#182A23', '#243C33', '#10B981', '#34D399', '#ECFDF5', '#94A3B8'],
    colors: {
      bg: '#08100D',
      headerBg: '#0D1713',
      sidebarBg: '#111F1A',
      surface: '#111F1A',
      panel: '#182A23',
      border: '#243C33',
      accent: '#10B981',
      accentHover: '#34D399',
      accentText: '#062016',
      text: '#ECFDF5',
      muted: '#94A3B8',
    },
    fonts: {
      display: 'Plus Jakarta Sans',
      body: 'Be Vietnam Pro',
      mono: 'JetBrains Mono',
    },
    updatedAt: 0,
  },
  {
    id: 'midnight_sapphire',
    name: 'Midnight Sapphire Pro',
    mode: 'dark',
    paletteSwatches: ['#090D16', '#0F1524', '#131B2E', '#1B253D', '#293552', '#3B82F6', '#60A5FA', '#F1F5F9', '#94A3B8'],
    colors: {
      bg: '#090D16',
      headerBg: '#0F1524',
      sidebarBg: '#131B2E',
      surface: '#131B2E',
      panel: '#1B253D',
      border: '#293552',
      accent: '#3B82F6',
      accentHover: '#60A5FA',
      accentText: '#FFFFFF',
      text: '#F1F5F9',
      muted: '#94A3B8',
    },
    fonts: {
      display: 'Montserrat',
      body: 'Inter',
      mono: 'JetBrains Mono',
    },
    updatedAt: 0,
  },
  {
    id: 'terracotta_craft',
    name: 'Terracotta Woodcraft',
    mode: 'dark',
    paletteSwatches: ['#120E0D', '#191311', '#211916', '#2B211D', '#3D302A', '#E07A5F', '#F29C85', '#FAF5F0', '#B8A9A0'],
    colors: {
      bg: '#120E0D',
      headerBg: '#191311',
      sidebarBg: '#211916',
      surface: '#211916',
      panel: '#2B211D',
      border: '#3D302A',
      accent: '#E07A5F',
      accentHover: '#F29C85',
      accentText: '#140C0A',
      text: '#FAF5F0',
      muted: '#B8A9A0',
    },
    fonts: {
      display: 'Lora',
      body: 'Be Vietnam Pro',
      mono: 'JetBrains Mono',
    },
    updatedAt: 0,
  },
  {
    id: 'daylight_editorial',
    name: 'Daylight Studio (Sáng)',
    mode: 'light',
    paletteSwatches: ['#F4F3EE', '#FFFFFF', '#FAF9F6', '#ECEAE1', '#D6D3C9', '#B47B2B', '#9A651D', '#18181B', '#52525B'],
    colors: {
      bg: '#F4F3EE',
      headerBg: '#FFFFFF',
      sidebarBg: '#FAF9F6',
      surface: '#FFFFFF',
      panel: '#ECEAE1',
      border: '#D6D3C9',
      accent: '#B47B2B',
      accentHover: '#9A651D',
      accentText: '#FFFFFF',
      text: '#18181B',
      muted: '#52525B',
    },
    fonts: {
      display: 'Plus Jakarta Sans',
      body: 'Be Vietnam Pro',
      mono: 'JetBrains Mono',
    },
    updatedAt: 0,
  },
];

export function normalizeHexColor(input: unknown, fallback = '#0B0C0E'): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  const hexMatch = trimmed.match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hexMatch) {
    const raw = hexMatch[1];
    if (raw.length === 3) {
      return `#${raw
        .split('')
        .map((c) => c + c)
        .join('')
        .toUpperCase()}`;
    }
    return `#${raw.toUpperCase()}`;
  }
  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i
  );
  if (rgbMatch) {
    const toHex = (n: number) =>
      Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
    return `#${toHex(Number(rgbMatch[1]))}${toHex(Number(rgbMatch[2]))}${toHex(Number(rgbMatch[3]))}`;
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex, '#000000').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

export function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

export function getColorSaturation(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max === min) return 0;
  const l = (max + min) / 2;
  const d = max - min;
  return l > 0.5 ? d / (2 - max - min) : d / (max + min);
}

export function getContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = getRelativeLuminance(fgHex);
  const l2 = getRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickReadableTextOnColor(bgHex: string): string {
  const darkInk = '#0B0C0E';
  const lightInk = '#FFFFFF';
  return getContrastRatio(darkInk, bgHex) >= getContrastRatio(lightInk, bgHex)
    ? darkInk
    : lightInk;
}

export function parseColorPaletteInput(rawText: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const push = (hex: string) => {
    const norm = normalizeHexColor(hex, '');
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    found.push(norm);
  };

  // Support Coolors URL e.g. https://coolors.co/0b0c0e-14161b-d4a359-f5f5f7
  const coolorsMatch = rawText.match(/coolors\.co\/(?:palette\/)?([0-9a-fA-F-]{6,})/i);
  if (coolorsMatch?.[1]) {
    for (const part of coolorsMatch[1].split('-')) {
      if (/^[0-9a-fA-F]{6}$/.test(part)) {
        push(`#${part}`);
      }
    }
  }

  // Match explicit hex codes (#RGB or #RRGGBB)
  const hexMatches = rawText.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) ?? [];
  for (const m of hexMatches) {
    push(m);
  }

  // Match bare 6-digit hex tokens separated by spaces/commas/newlines
  const bareMatches = rawText.match(/(?:^|[\s,;|/])([0-9a-fA-F]{6})(?=$|[\s,;|/])/g) ?? [];
  for (const m of bareMatches) {
    const clean = m.replace(/[^0-9a-fA-F]/g, '');
    if (clean.length === 6) {
      push(`#${clean}`);
    }
  }

  // Match rgb(...) / rgba(...)
  const rgbMatches = rawText.match(/rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}[^)]*\)/gi) ?? [];
  for (const m of rgbMatches) {
    push(m);
  }

  return found.slice(0, 16);
}

export function autoAssignPaletteToTheme(
  swatches: string[],
  currentTheme: AppThemeConfig,
  preferredMode?: 'dark' | 'light'
): AppThemeConfig {
  const valid = swatches
    .map((s) => normalizeHexColor(s, ''))
    .filter((s) => s.length === 7);
  if (valid.length === 0) return currentTheme;

  const sortedByLum = [...valid].sort(
    (a, b) => getRelativeLuminance(a) - getRelativeLuminance(b)
  );
  const darkest = sortedByLum[0];
  const lightest = sortedByLum[sortedByLum.length - 1];

  const isLight =
    preferredMode === 'light'
      ? true
      : preferredMode === 'dark'
        ? false
        : getRelativeLuminance(valid[0]) > 0.45 ||
          (sortedByLum.filter((c) => getRelativeLuminance(c) > 0.55).length >
            sortedByLum.filter((c) => getRelativeLuminance(c) < 0.25).length);

  // Pick most vibrant swatch that isn't identical to bg
  const bg = isLight
    ? getRelativeLuminance(lightest) > 0.65
      ? lightest
      : mixHexColors(lightest, '#FFFFFF', 0.55)
    : getRelativeLuminance(darkest) < 0.12
      ? darkest
      : mixHexColors(darkest, '#0B0C0E', 0.45);

  const neutralCandidates = sortedByLum.filter((c) => c !== bg);
  const saturatedCandidates = [...valid]
    .filter((c) => c !== bg)
    .sort((a, b) => {
      const scoreA = getColorSaturation(a) * 2 + (getContrastRatio(a, bg) > 2.2 ? 0.5 : 0);
      const scoreB = getColorSaturation(b) * 2 + (getContrastRatio(b, bg) > 2.2 ? 0.5 : 0);
      return scoreB - scoreA;
    });

  const accent = saturatedCandidates[0] || currentTheme.colors.accent;
  const accentHover = isLight
    ? mixHexColors(accent, '#000000', 0.14)
    : mixHexColors(accent, '#FFFFFF', 0.16);
  const accentText = pickReadableTextOnColor(accent);

  const surface = isLight
    ? mixHexColors(bg, '#FFFFFF', 0.65)
    : neutralCandidates.find(
        (c) =>
          getRelativeLuminance(c) > getRelativeLuminance(bg) &&
          getRelativeLuminance(c) < 0.15 &&
          getColorSaturation(c) < 0.45
      ) || mixHexColors(bg, '#FFFFFF', 0.045);

  const headerBg = isLight
    ? mixHexColors(bg, '#FFFFFF', 0.78)
    : mixHexColors(bg, surface, 0.72);
  const sidebarBg = surface;
  const panel = isLight
    ? mixHexColors(bg, '#000000', 0.055)
    : mixHexColors(surface, '#FFFFFF', 0.055);
  const border = isLight
    ? mixHexColors(bg, '#000000', 0.14)
    : mixHexColors(panel, '#FFFFFF', 0.11);

  const rawTextCandidate = isLight ? darkest : lightest;
  const text =
    getContrastRatio(rawTextCandidate, bg) >= 6
      ? rawTextCandidate
      : isLight
        ? '#18181B'
        : '#F5F5F7';
  const muted = isLight
    ? mixHexColors(text, bg, 0.36)
    : mixHexColors(text, bg, 0.38);

  return {
    ...currentTheme,
    mode: isLight ? 'light' : 'dark',
    paletteSwatches: valid,
    colors: {
      bg,
      headerBg,
      sidebarBg,
      surface,
      panel,
      border,
      accent,
      accentHover,
      accentText,
      text,
      muted,
    },
    updatedAt: Date.now(),
  };
}

export function normalizeAppThemeConfig(
  raw?: Partial<AppThemeConfig> | null
): AppThemeConfig {
  const base = DEFAULT_APP_THEME_CONFIG;
  const colorsRaw: Partial<AppThemeColors> = raw?.colors ?? {};
  const fontsRaw: Partial<AppThemeFonts> = raw?.fonts ?? {};
  const bg = normalizeHexColor(colorsRaw.bg, base.colors.bg);
  const isLight = raw?.mode === 'light' || (raw?.mode !== 'dark' && getRelativeLuminance(bg) > 0.45);
  const accent = normalizeHexColor(colorsRaw.accent, base.colors.accent);
  const text = normalizeHexColor(colorsRaw.text, isLight ? '#18181B' : base.colors.text);

  const colors: AppThemeColors = {
    bg,
    headerBg: normalizeHexColor(colorsRaw.headerBg, base.colors.headerBg),
    sidebarBg: normalizeHexColor(colorsRaw.sidebarBg, base.colors.sidebarBg),
    surface: normalizeHexColor(colorsRaw.surface, base.colors.surface),
    panel: normalizeHexColor(colorsRaw.panel, base.colors.panel),
    border: normalizeHexColor(colorsRaw.border, base.colors.border),
    accent,
    accentHover: normalizeHexColor(
      colorsRaw.accentHover,
      isLight ? mixHexColors(accent, '#000000', 0.14) : mixHexColors(accent, '#FFFFFF', 0.14)
    ),
    accentText: normalizeHexColor(colorsRaw.accentText, pickReadableTextOnColor(accent)),
    text,
    muted: normalizeHexColor(colorsRaw.muted, isLight ? '#52525B' : base.colors.muted),
  };

  const paletteSwatches = Array.isArray(raw?.paletteSwatches) && raw.paletteSwatches.length > 0
    ? raw.paletteSwatches.map((s) => normalizeHexColor(s, '')).filter((s) => s.length === 7)
    : [...base.paletteSwatches];

  return {
    id: typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : base.id,
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : base.name,
    mode: isLight ? 'light' : raw?.mode === 'custom' ? 'custom' : 'dark',
    paletteSwatches,
    colors,
    fonts: {
      display:
        typeof fontsRaw.display === 'string' && fontsRaw.display.trim()
          ? fontsRaw.display.trim()
          : base.fonts.display,
      body:
        typeof fontsRaw.body === 'string' && fontsRaw.body.trim()
          ? fontsRaw.body.trim()
          : base.fonts.body,
      mono:
        typeof fontsRaw.mono === 'string' && fontsRaw.mono.trim()
          ? fontsRaw.mono.trim()
          : base.fonts.mono,
    },
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

export function isThemeMatchingDefault(theme: AppThemeConfig): boolean {
  const def = DEFAULT_APP_THEME_CONFIG;
  return (
    theme.mode === def.mode &&
    theme.colors.bg === def.colors.bg &&
    theme.colors.headerBg === def.colors.headerBg &&
    theme.colors.sidebarBg === def.colors.sidebarBg &&
    theme.colors.surface === def.colors.surface &&
    theme.colors.panel === def.colors.panel &&
    theme.colors.border === def.colors.border &&
    theme.colors.accent === def.colors.accent &&
    theme.colors.accentHover === def.colors.accentHover &&
    theme.colors.accentText === def.colors.accentText &&
    theme.colors.text === def.colors.text &&
    theme.colors.muted === def.colors.muted &&
    theme.fonts.display === def.fonts.display &&
    theme.fonts.body === def.fonts.body &&
    theme.fonts.mono === def.fonts.mono
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyAppThemeToDocument(themeInput: AppThemeConfig): void {
  if (typeof document === 'undefined') return;
  const theme = normalizeAppThemeConfig(themeInput);
  const root = document.documentElement;
  const c = theme.colors;
  const isLight = theme.mode === 'light' || getRelativeLuminance(c.bg) > 0.45;
  const isCustom = !isThemeMatchingDefault(theme);

  root.dataset.studioThemeMode = isLight ? 'light' : 'dark';
  root.dataset.studioThemeCustom = isCustom ? 'true' : 'false';

  if (isLight) {
    root.classList.remove('dark');
  } else {
    root.classList.add('dark');
  }

  root.style.setProperty('--studio-bg', c.bg);
  root.style.setProperty('--studio-header-bg', c.headerBg);
  root.style.setProperty('--studio-sidebar-bg', c.sidebarBg);
  root.style.setProperty('--studio-surface', c.surface);
  root.style.setProperty('--studio-panel', c.panel);
  root.style.setProperty('--studio-border-hex', c.border);
  root.style.setProperty('--studio-border', hexToRgba(c.border, isLight ? 0.85 : 0.72));
  root.style.setProperty('--studio-border-subtle', isLight ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.09)');
  root.style.setProperty('--studio-gold', c.accent);
  root.style.setProperty('--studio-gold-hover', c.accentHover);
  root.style.setProperty('--studio-gold-contrast', c.accentText);
  root.style.setProperty('--studio-accent-soft', hexToRgba(c.accent, isLight ? 0.14 : 0.16));
  root.style.setProperty('--studio-text', c.text);
  root.style.setProperty('--studio-muted', c.muted);
  root.style.setProperty('--studio-scrollbar-track', isLight ? mixHexColors(c.bg, '#000000', 0.04) : c.headerBg);
  root.style.setProperty('--studio-scrollbar-thumb', c.border);
  root.style.setProperty('--studio-hover-bg', isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(255, 255, 255, 0.06)');

  root.style.setProperty(
    '--app-font-body',
    `'${theme.fonts.body}', 'Be Vietnam Pro', 'Plus Jakarta Sans', system-ui, sans-serif`
  );
  root.style.setProperty(
    '--app-font-display',
    `'${theme.fonts.display}', 'Plus Jakarta Sans', 'Be Vietnam Pro', system-ui, sans-serif`
  );
  root.style.setProperty(
    '--app-font-mono',
    `'${theme.fonts.mono}', 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`
  );

  if (document.body) {
    document.body.style.backgroundColor = c.bg;
    document.body.style.color = c.text;
    document.body.style.fontFamily = `var(--app-font-body)`;
  }
}
