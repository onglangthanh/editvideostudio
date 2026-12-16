export type MotionFontClassification =
  | 'Serif'
  | 'Sans Serif'
  | 'Condensed'
  | 'Display'
  | 'Editorial'
  | 'Geometric'
  | 'Handwritten'
  | 'Decorative';

export interface CuratedFontEntry {
  family: string;
  classification: MotionFontClassification;
  weights: Array<'400' | '500' | '600' | '700' | '800' | '900'>;
  vietnameseVerified: boolean;
  license: 'SIL Open Font License' | 'Apache License 2.0';
  source: 'Google Fonts';
  fallbackStack: string;
  personality: string;
  recommendedThemes: string[];
}

export interface FontPairingPreset {
  id: string;
  label: string;
  themeLabel: string;
  primaryFont: string;
  secondaryFont: string;
  primaryWeight: '600' | '700' | '800';
  secondaryWeight: '400' | '500' | '600';
  description: string;
}

export const VIETNAMESE_TEST_SENTENCE =
  'Định vị thương hiệu Việt — Sắc nét từng khung hình 2026';

export const FONT_CLASSIFICATION_LABELS: Record<MotionFontClassification, string> = {
  Serif: 'Serif (Có chân cổ điển)',
  'Sans Serif': 'Sans Serif (Hiện đại dễ đọc)',
  Condensed: 'Condensed (Hẹp cao, mạnh mẽ)',
  Display: 'Display (Tiêu đề ấn tượng)',
  Editorial: 'Editorial (Tạp chí kể chuyện)',
  Geometric: 'Geometric (Hình học công nghệ)',
  Handwritten: 'Handwritten (Viết tay cảm xúc)',
  Decorative: 'Decorative (Nghệ thuật trang trí)',
};

export const CURATED_OPENING_FONTS: CuratedFontEntry[] = [
  // 1. Serif
  {
    family: 'Playfair Display',
    classification: 'Serif',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Playfair Display", "Lora", Georgia, serif',
    personality: 'Sang trọng, điện ảnh, tương phản nét mảnh – đậm tinh tế',
    recommendedThemes: ['drama', 'romantic', 'editorial'],
  },
  {
    family: 'Lora',
    classification: 'Serif',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Lora", Georgia, serif',
    personality: 'Ấm áp, tự sự, chân chữ mềm cân bằng cho phụ đề và trích dẫn',
    recommendedThemes: ['documentary', 'romantic', 'editorial'],
  },
  {
    family: 'Cormorant Garamond',
    classification: 'Serif',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Cormorant Garamond", "Playfair Display", Georgia, serif',
    personality: 'Cổ điển thanh mảnh, giàu chất thơ cho Drama & Trữ tình',
    recommendedThemes: ['drama', 'romantic'],
  },
  {
    family: 'Merriweather',
    classification: 'Serif',
    weights: ['400', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Merriweather", Georgia, serif',
    personality: 'Vững chãi, dễ đọc trên nền phim tài liệu và phóng sự',
    recommendedThemes: ['documentary', 'editorial', 'retro'],
  },

  // 2. Sans Serif
  {
    family: 'Be Vietnam Pro',
    classification: 'Sans Serif',
    weights: ['400', '500', '600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Be Vietnam Pro", system-ui, sans-serif',
    personality: 'Chuẩn dấu tiếng Việt sắc nét, hình khối cân đối mọi cỡ chữ',
    recommendedThemes: ['documentary', 'advertising', 'editorial', 'industrial'],
  },
  {
    family: 'Inter',
    classification: 'Sans Serif',
    weights: ['400', '500', '600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Inter", "Be Vietnam Pro", system-ui, sans-serif',
    personality: 'Trung tính, sạch sẽ, lý tưởng cho phụ đề, timecode & chỉ số',
    recommendedThemes: ['documentary', 'industrial', 'advertising'],
  },
  {
    family: 'Plus Jakarta Sans',
    classification: 'Sans Serif',
    weights: ['500', '600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Plus Jakarta Sans", "Be Vietnam Pro", system-ui, sans-serif',
    personality: 'Đương đại, năng động, tinh tế cho thương mại & biên tập',
    recommendedThemes: ['advertising', 'editorial'],
  },
  {
    family: 'Roboto',
    classification: 'Sans Serif',
    weights: ['400', '500', '700'],
    vietnameseVerified: true,
    license: 'Apache License 2.0',
    source: 'Google Fonts',
    fallbackStack: '"Roboto", "Be Vietnam Pro", system-ui, sans-serif',
    personality: 'Kỹ thuật chuẩn mực, ổn định trên mọi kích thước video',
    recommendedThemes: ['documentary', 'industrial'],
  },

  // 3. Condensed
  {
    family: 'Oswald',
    classification: 'Condensed',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Oswald", "Barlow Condensed", "Be Vietnam Pro", sans-serif',
    personality: 'Nén dọc uy lực, nổi bật trên poster, phim tài liệu & công nghiệp',
    recommendedThemes: ['documentary', 'drama', 'industrial', 'retro'],
  },
  {
    family: 'Barlow Condensed',
    classification: 'Condensed',
    weights: ['500', '600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Barlow Condensed", "Oswald", "Be Vietnam Pro", sans-serif',
    personality: 'Công nghiệp chính xác, bo góc nhẹ, cực gọn cho tiêu đề rộng',
    recommendedThemes: ['industrial', 'documentary', 'advertising'],
  },
  {
    family: 'Antonio',
    classification: 'Condensed',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Antonio", "Oswald", sans-serif',
    personality: 'Nhịp thẳng đứng cao vút, phù hợp title dọc 9:16 và kinetic',
    recommendedThemes: ['experimental', 'drama', 'advertising'],
  },

  // 4. Display
  {
    family: 'Syne',
    classification: 'Display',
    weights: ['600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Syne", "Space Grotesk", "Be Vietnam Pro", sans-serif',
    personality: 'Táo bạo, bất đối xứng nghệ thuật cho thử nghiệm & thời trang',
    recommendedThemes: ['experimental', 'advertising'],
  },
  {
    family: 'Bricolage Grotesque',
    classification: 'Display',
    weights: ['500', '600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Bricolage Grotesque", "Be Vietnam Pro", sans-serif',
    personality: 'Cá tính biểu cảm, độ nét cao cho quảng cáo & retro hiện đại',
    recommendedThemes: ['advertising', 'retro', 'editorial'],
  },
  {
    family: 'Archivo Black',
    classification: 'Display',
    weights: ['400'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Archivo Black", "Be Vietnam Pro", sans-serif',
    personality: 'Khối chữ dày nặng, tạo cú đấm thị giác tức thì',
    recommendedThemes: ['advertising', 'experimental', 'industrial'],
  },

  // 5. Editorial
  {
    family: 'Fraunces',
    classification: 'Editorial',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Fraunces", "Playfair Display", Georgia, serif',
    personality: 'Tạp chí đương đại, nét mềm sâu lắng cho chuyên đề & văn hóa',
    recommendedThemes: ['editorial', 'retro', 'romantic'],
  },
  {
    family: 'Newsreader',
    classification: 'Editorial',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Newsreader", "Lora", Georgia, serif',
    personality: 'Báo chí & phim tài liệu nghiêm túc, rõ nét ở mọi khổ màn hình',
    recommendedThemes: ['editorial', 'documentary'],
  },
  {
    family: 'DM Serif Display',
    classification: 'Editorial',
    weights: ['400'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"DM Serif Display", "Playfair Display", Georgia, serif',
    personality: 'Tiêu đề tạp chí khổ lớn sắc nét, tương phản mạnh',
    recommendedThemes: ['editorial', 'drama'],
  },

  // 6. Geometric
  {
    family: 'Space Grotesk',
    classification: 'Geometric',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Space Grotesk", "Be Vietnam Pro", sans-serif',
    personality: 'Hình học sắc sảo mang hơi thở công nghệ & thể nghiệm',
    recommendedThemes: ['experimental', 'industrial', 'advertising'],
  },
  {
    family: 'Montserrat',
    classification: 'Geometric',
    weights: ['400', '500', '600', '700', '800'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Montserrat", "Be Vietnam Pro", sans-serif',
    personality: 'Hình học cân xứng, rất hiệu quả khi kéo tracking mở rộng',
    recommendedThemes: ['advertising', 'drama', 'industrial'],
  },
  {
    family: 'Chakra Petch',
    classification: 'Geometric',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Chakra Petch", "Space Grotesk", sans-serif',
    personality: 'Cạnh vát kỹ thuật số, phù hợp kiến trúc, CAD và công nghiệp',
    recommendedThemes: ['industrial', 'experimental'],
  },

  // 7. Handwritten
  {
    family: 'Dancing Script',
    classification: 'Handwritten',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Dancing Script", "Lora", cursive',
    personality: 'Nét bút mềm mại uyển chuyển cho nhạc trữ tình & kỷ niệm',
    recommendedThemes: ['romantic', 'retro'],
  },
  {
    family: 'Pacifico',
    classification: 'Handwritten',
    weights: ['400'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Pacifico", "Dancing Script", cursive',
    personality: 'Cổ điển thập niên 60-70 ấm áp, thân thiện',
    recommendedThemes: ['retro', 'romantic'],
  },
  {
    family: 'Patrick Hand',
    classification: 'Handwritten',
    weights: ['400'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Patrick Hand", "Be Vietnam Pro", cursive',
    personality: 'Ghi chú viết tay mộc mạc, gần gũi như sổ nhật ký',
    recommendedThemes: ['documentary', 'retro', 'romantic'],
  },

  // 8. Decorative
  {
    family: 'Philosopher',
    classification: 'Decorative',
    weights: ['400', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Philosopher", "Playfair Display", serif',
    personality: 'Đuôi chữ uốn nhẹ trang trí, hợp tác phẩm nghệ thuật & nhạc thơ',
    recommendedThemes: ['romantic', 'editorial', 'retro'],
  },
  {
    family: 'Cinzel',
    classification: 'Decorative',
    weights: ['500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"Cinzel", "Playfair Display", Georgia, serif',
    personality: 'Chữ khắc đá cổ điển, uy nghi cho phim kịch tính & di sản',
    recommendedThemes: ['drama', 'documentary'],
  },
  {
    family: 'JetBrains Mono',
    classification: 'Decorative',
    weights: ['400', '500', '600', '700'],
    vietnameseVerified: true,
    license: 'SIL Open Font License',
    source: 'Google Fonts',
    fallbackStack: '"JetBrains Mono", ui-monospace, monospace',
    personality: 'Monospace kỹ thuật, chính xác cho timecode, tọa độ & telemetry',
    recommendedThemes: ['industrial', 'documentary', 'experimental', 'retro'],
  },
];

export const FONT_PAIRING_PRESETS: FontPairingPreset[] = [
  {
    id: 'pair_doc_archive',
    label: 'Newsreader + JetBrains Mono',
    themeLabel: 'Tài liệu / Phóng sự',
    primaryFont: 'Newsreader',
    secondaryFont: 'JetBrains Mono',
    primaryWeight: '700',
    secondaryWeight: '500',
    description: 'Tiêu đề báo chí trầm lắng kết hợp nhãn thời gian / tọa độ kỹ thuật.',
  },
  {
    id: 'pair_drama_cinema',
    label: 'Cinzel + Inter',
    themeLabel: 'Kịch tính / Điện ảnh',
    primaryFont: 'Cinzel',
    secondaryFont: 'Inter',
    primaryWeight: '700',
    secondaryWeight: '400',
    description: 'Chữ khắc trang trọng đối lập phụ đề tối giản giãn rộng.',
  },
  {
    id: 'pair_ads_impact',
    label: 'Archivo Black + Plus Jakarta Sans',
    themeLabel: 'Quảng cáo / Thương mại',
    primaryFont: 'Archivo Black',
    secondaryFont: 'Plus Jakarta Sans',
    primaryWeight: '700',
    secondaryWeight: '600',
    description: 'Headline khối dày tạo điểm nhấn cùng CTA hiện đại rõ nét.',
  },
  {
    id: 'pair_romantic_lyric',
    label: 'Dancing Script + Lora',
    themeLabel: 'Trữ tình / Lãng mạn',
    primaryFont: 'Dancing Script',
    secondaryFont: 'Lora',
    primaryWeight: '700',
    secondaryWeight: '500',
    description: 'Nét bút mềm bay bổng đi cùng serif tự sự giàu cảm xúc.',
  },
  {
    id: 'pair_experimental_avant',
    label: 'Syne + Space Grotesk',
    themeLabel: 'Thể nghiệm / Sáng tạo',
    primaryFont: 'Syne',
    secondaryFont: 'Space Grotesk',
    primaryWeight: '800',
    secondaryWeight: '500',
    description: 'Phá cách về tỷ lệ nét, phù hợp kinetic grid và cắt nhịp nhanh.',
  },
  {
    id: 'pair_editorial_mag',
    label: 'Fraunces + Be Vietnam Pro',
    themeLabel: 'Tạp chí / Kiến thức',
    primaryFont: 'Fraunces',
    secondaryFont: 'Be Vietnam Pro',
    primaryWeight: '700',
    secondaryWeight: '500',
    description: 'Tinh thần ấn phẩm tạp chí cao cấp, đọc mượt cả tiêu đề và chú thích.',
  },
  {
    id: 'pair_retro_vinyl',
    label: 'Bricolage Grotesque + Merriweather',
    themeLabel: 'Hoài cổ / Vintage',
    primaryFont: 'Bricolage Grotesque',
    secondaryFont: 'Merriweather',
    primaryWeight: '800',
    secondaryWeight: '400',
    description: 'Đậm chất poster in ấn thập niên 70-80 với sắc ấm hoài niệm.',
  },
  {
    id: 'pair_industrial_cad',
    label: 'Chakra Petch + Barlow Condensed',
    themeLabel: 'Công nghiệp / Kiến trúc',
    primaryFont: 'Chakra Petch',
    secondaryFont: 'Barlow Condensed',
    primaryWeight: '700',
    secondaryWeight: '500',
    description: 'Hình khối kỹ thuật sắc cạnh, phối hợp hoàn hảo với đường CAD.',
  },
];

const CURATED_MAP = new Map(
  CURATED_OPENING_FONTS.map((f) => [f.family.toLowerCase(), f])
);

export function getCuratedFontInfo(family: string): CuratedFontEntry | undefined {
  const clean = family.split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
  return CURATED_MAP.get(clean);
}

export function resolveFontWithFallback(family: string): string {
  const clean = family.split(',')[0].replace(/['"]/g, '').trim();
  const entry = CURATED_MAP.get(clean.toLowerCase());
  if (entry) return entry.fallbackStack;
  if (!clean) return '"Be Vietnam Pro", system-ui, sans-serif';
  return `"${clean}", "Be Vietnam Pro", system-ui, sans-serif`;
}

export function isVietnameseFontVerified(family: string): boolean {
  const lower = family.toLowerCase();
  if (CURATED_MAP.has(lower.split(',')[0].replace(/['"]/g, '').trim())) return true;
  const known = [
    'inter',
    'montserrat',
    'be vietnam',
    'playfair',
    'space grotesk',
    'jetbrains',
    'roboto',
    'oswald',
    'lora',
    'dancing script',
    'plus jakarta',
    'sans-serif',
    'serif',
    'system-ui',
  ];
  return known.some((k) => lower.includes(k));
}

export function getAllCuratedFontFamilies(): string[] {
  return CURATED_OPENING_FONTS.map((f) => f.family);
}
