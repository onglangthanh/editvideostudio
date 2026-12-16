import {
  TemplateCategory,
  TemplateComponent,
  VideoTemplateDefinition,
} from '../types/template';

function makeTemplateThumbSvgDataUrl(options: {
  title: string;
  categoryLabel: string;
  aspectRatio: '16:9' | '9:16';
  slotCount: number;
  durationSec: number;
  accent: string;
}): string {
  const { title, categoryLabel, aspectRatio, slotCount, durationSec, accent } = options;
  const isVert = aspectRatio === '9:16';
  const w = 480;
  const h = 270;
  const frameW = isVert ? 116 : 380;
  const frameH = isVert ? 206 : 214;
  const frameX = Math.round((w - frameW) / 2);
  const frameY = Math.round((h - frameH) / 2);

  const safeTitle = title.replace(/[<>&"]/g, '');
  const safeCat = categoryLabel.replace(/[<>&"]/g, '');

  const barCount = Math.min(5, Math.max(3, slotCount));
  const barGap = 4;
  const totalBarArea = frameW - 28;
  const barW = Math.floor((totalBarArea - (barCount - 1) * barGap) / barCount);

  const bars = Array.from({ length: barCount }, (_, i) => {
    const x = frameX + 14 + i * (barW + barGap);
    const y = frameY + frameH - 30;
    return `<rect x="${x}" y="${y}" width="${barW}" height="8" rx="2" fill="${accent}" fill-opacity="${i === 0 ? '0.95' : '0.55'}"/>`;
  }).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#111318"/>
        <stop offset="100%" stop-color="#1A1D24"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#bg)"/>
    <rect x="${frameX}" y="${frameY}" width="${frameW}" height="${frameH}" rx="12" fill="#0B0C0E" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
    <rect x="${frameX + 14}" y="${frameY + 14}" width="${isVert ? 48 : 82}" height="18" rx="4" fill="#1F242D"/>
    <text x="${frameX + 20}" y="${frameY + 26}" font-family="sans-serif" font-size="10" font-weight="700" fill="${accent}">${aspectRatio}</text>
    <text x="${frameX + frameW - 14}" y="${frameY + 26}" text-anchor="end" font-family="monospace" font-size="10" fill="#9CA3AF">${durationSec}s · ${slotCount} đoạn</text>
    <text x="${frameX + 14}" y="${frameY + (isVert ? 78 : 86)}" font-family="sans-serif" font-size="${isVert ? 12 : 14}" font-weight="700" fill="#F5F5F7">${safeCat}</text>
    <text x="${frameX + 14}" y="${frameY + (isVert ? 102 : 112)}" font-family="sans-serif" font-size="${isVert ? 11 : 13}" font-weight="600" fill="#D1D5DB">${safeTitle.slice(0, isVert ? 18 : 38)}</text>
    ${isVert && safeTitle.length > 18 ? `<text x="${frameX + 14}" y="${frameY + 118}" font-family="sans-serif" font-size="11" font-weight="600" fill="#D1D5DB">${safeTitle.slice(18, 36)}</text>` : ''}
    ${bars}
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

interface SlotSeed {
  name: string;
  hint: string;
  duration: number;
  caption?: string;
  allowOriginalAudio?: boolean;
}

function buildStandardTemplate(params: {
  id: string;
  name: string;
  category: TemplateCategory;
  categoryLabel: string;
  description: string;
  aspectRatio: '16:9' | '9:16';
  slots: SlotSeed[];
  introTitle: string;
  outroSubtitle?: string;
  introDuration?: number;
  outroDuration?: number;
  accent?: string;
}): VideoTemplateDefinition {
  const introDur = params.introDuration ?? 3.5;
  const outroDur = params.outroDuration ?? 4.5;
  const isVert = params.aspectRatio === '9:16';
  const resolution = isVert
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };

  const components: TemplateComponent[] = [];
  let cursor = 0;

  // 1. Locked Intro
  components.push({
    id: `${params.id}_intro`,
    kind: 'intro',
    name: 'Intro Thương hiệu Thiện Linh',
    startTime: 0,
    duration: introDur,
    trackId: 'track_video',
    layerOrder: 1,
    transitionIn: 'none',
    transitionDuration: 0.4,
    fadeIn: 0.3,
    fadeOut: 0.25,
    locked: true,
    replaceable: false,
    backgroundColor: '#0E1014',
  });
  cursor += introDur;

  // 2. Replaceable Media Slots + Locked/Editable Captions
  params.slots.forEach((slot, idx) => {
    const slotStart = Number(cursor.toFixed(2));
    components.push({
      id: `${params.id}_slot_${idx + 1}`,
      kind: 'video_slot',
      name: slot.name,
      slotHint: slot.hint,
      slotOrder: idx + 1,
      startTime: slotStart,
      duration: slot.duration,
      trackId: 'track_video',
      layerOrder: 1,
      transitionIn: idx === 0 ? 'fade' : 'dissolve',
      transitionDuration: 0.5,
      fadeIn: 0,
      fadeOut: 0,
      locked: false,
      replaceable: true,
      fit: 'cover',
      allowOriginalAudio: slot.allowOriginalAudio ?? false,
    });

    if (slot.caption) {
      components.push({
        id: `${params.id}_txt_${idx + 1}`,
        kind: 'text',
        name: `Chú thích: ${slot.name}`,
        startTime: Number((slotStart + 0.35).toFixed(2)),
        duration: Number(Math.max(1.8, slot.duration - 0.7).toFixed(2)),
        trackId: 'track_text',
        layerOrder: 3,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: 0,
        fadeOut: 0.3,
        locked: false,
        replaceable: true,
        textConfig: {
          text: slot.caption,
          fontFamily: 'Be Vietnam Pro',
          fontSize: isVert ? 32 : 34,
          fontWeight: '600',
          color: '#F5F5F7',
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0,
          textAlign: 'center',
          x: 50,
          y: isVert ? 80 : 84,
          maxWidthPercent: isVert ? 86 : 82,
          opacity: 1,
        },
      });
    }

    cursor += slot.duration;
  });

  const bodyEnd = Number(cursor.toFixed(2));

  // 3. Locked Brand Text Tag across body
  components.push({
    id: `${params.id}_brand_badge_txt`,
    kind: 'text',
    name: 'Nhận diện thương hiệu (Khóa)',
    startTime: introDur,
    duration: Number(Math.max(2, bodyEnd - introDur).toFixed(2)),
    trackId: 'track_text',
    layerOrder: 4,
    transitionIn: 'none',
    transitionDuration: 0,
    fadeIn: 0,
    fadeOut: 0.3,
    locked: true,
    replaceable: false,
    textConfig: {
      text: 'THIỆN LINH PLYWOOD',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: isVert ? 24 : 26,
      fontWeight: '700',
      color: '#D4A359',
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0,
      textAlign: 'left',
      x: isVert ? 24 : 16,
      y: isVert ? 10 : 11,
      maxWidthPercent: 45,
      opacity: 0.95,
    },
  });

  // 4. Locked Outro
  components.push({
    id: `${params.id}_outro`,
    kind: 'outro',
    name: 'Outro Liên hệ Thiện Linh',
    startTime: bodyEnd,
    duration: outroDur,
    trackId: 'track_video',
    layerOrder: 1,
    transitionIn: 'dissolve',
    transitionDuration: 0.5,
    fadeIn: 0,
    fadeOut: 0.45,
    locked: true,
    replaceable: false,
    backgroundColor: '#0E1014',
  });

  const totalDuration = Number((bodyEnd + outroDur).toFixed(2));

  // 5. Locked Brand Watermark Logo over body
  components.push({
    id: `${params.id}_watermark`,
    kind: 'overlay',
    name: 'Logo thương hiệu Thiện Linh',
    startTime: introDur,
    duration: Number(Math.max(2, bodyEnd - introDur).toFixed(2)),
    trackId: 'track_overlay',
    layerOrder: 2,
    transitionIn: 'none',
    transitionDuration: 0,
    fadeIn: 0.3,
    fadeOut: 0.3,
    locked: true,
    replaceable: false,
    overlayConfig: {
      isBrandLogo: true,
      x: isVert ? 82 : 86,
      y: isVert ? 10 : 11,
      scale: isVert ? 26 : 18,
      opacity: 0.92,
    },
  });

  // 6. Editable Background Music across entire template (Admin can lock when customizing)
  components.push({
    id: `${params.id}_bgm`,
    kind: 'audio',
    name: 'Nhạc nền Doanh nghiệp Thiện Linh',
    startTime: 0,
    duration: totalDuration,
    trackId: 'track_audio',
    layerOrder: 0,
    transitionIn: 'none',
    transitionDuration: 0,
    fadeIn: 0.8,
    fadeOut: 1.2,
    locked: false,
    replaceable: false,
    permission: 'editable',
    editableRules: { allowAudioVolume: true, allowAudioReplace: true },
    audioConfig: {
      useAmbientPreset: true,
      volume: 0.42,
      muted: false,
    },
  });

  return {
    id: params.id,
    name: params.name,
    category: params.category,
    description: params.description,
    aspectRatio: params.aspectRatio,
    fps: 30,
    resolution,
    totalDuration,
    thumbnailDataUrl: makeTemplateThumbSvgDataUrl({
      title: params.name,
      categoryLabel: params.categoryLabel,
      aspectRatio: params.aspectRatio,
      slotCount: params.slots.length,
      durationSec: Math.round(totalDuration),
      accent: params.accent ?? '#D4A359',
    }),
    isBuiltIn: true,
    createdAt: 1740000000000,
    updatedAt: 1740000000000,
    logoEnabled: true,
    watermark: {
      enabled: true,
      x: isVert ? 82 : 86,
      y: isVert ? 10 : 11,
      scale: isVert ? 26 : 18,
      opacity: 0.92,
    },
    introOutro: {
      useSharedIntro: true,
      useSharedOutro: true,
      introDuration: introDur,
      outroDuration: outroDur,
      introTitle: params.introTitle,
      outroSubtitle: params.outroSubtitle,
    },
    components,
  };
}

export const BUILT_IN_TEMPLATES: VideoTemplateDefinition[] = [
  buildStandardTemplate({
    id: 'tpl_factory_5slots_16x9',
    name: 'Nhà máy Thiện Linh — Chuẩn 5 phân đoạn',
    category: 'factory',
    categoryLabel: 'Video nhà máy',
    description:
      'Mẫu chuẩn truyền thông nội bộ gồm Intro, 5 cảnh quay nhà máy từ toàn cảnh đến sản phẩm hoàn thiện và Outro liên hệ.',
    aspectRatio: '16:9',
    introTitle: 'HỆ THỐNG NHÀ MÁY SẢN XUẤT VÁN ÉP THIỆN LINH',
    slots: [
      {
        name: 'Đoạn 1: Toàn cảnh nhà máy',
        hint: 'Flycam hoặc góc rộng khu xưởng Thiện Linh Plywood',
        duration: 4.5,
        caption: 'Quy mô nhà máy hiện đại · Chủ động nguồn cung ổn định',
      },
      {
        name: 'Đoạn 2: Máy móc sản xuất',
        hint: 'Dây chuyền lạng gỗ, máy ép nhiệt hoặc chà nhám CNC',
        duration: 4.5,
        caption: 'Dây chuyền ép nhiệt tự động · Kiểm soát độ dày chính xác',
      },
      {
        name: 'Đoạn 3: Công nhân thao tác',
        hint: 'Đội ngũ kỹ thuật vận hành & kiểm tra chất lượng',
        duration: 4.5,
        caption: 'Kiểm định QC nghiêm ngặt trên từng công đoạn',
      },
      {
        name: 'Đoạn 4: Sản phẩm',
        hint: 'Cận cảnh tấm ván ép phủ phim / ván ép nội thất hoàn thiện',
        duration: 4.5,
        caption: 'Bề mặt phẳng mịn · Độ bám keo & chống ẩm vượt trội',
      },
      {
        name: 'Đoạn 5: Hình ảnh bổ sung',
        hint: 'Kho bãi, xe nâng bốc xếp hoặc ảnh chụp sản phẩm thực tế',
        duration: 4.0,
        caption: 'Sẵn sàng giao hàng toàn quốc & xuất khẩu',
      },
    ],
  }),

  buildStandardTemplate({
    id: 'tpl_corporate_profile_16x9',
    name: 'Giới thiệu Doanh nghiệp & Năng lực Cung ứng',
    category: 'corporate',
    categoryLabel: 'Giới thiệu doanh nghiệp',
    description:
      'Video giới thiệu tổng quan Công ty Thiện Linh Plywood dành cho đối tác, chủ đầu tư và khách hàng B2B.',
    aspectRatio: '16:9',
    introTitle: 'CÔNG TY CỔ PHẦN VÁN ÉP THIỆN LINH',
    slots: [
      {
        name: 'Đoạn 1: Toàn cảnh nhà máy',
        hint: 'Cảnh tổng quan cổng nhà máy & phân xưởng chính',
        duration: 5.0,
        caption: 'Hơn 10 năm kinh nghiệm sản xuất ván ép công nghiệp',
      },
      {
        name: 'Đoạn 2: Máy móc sản xuất',
        hint: 'Hoạt động sản xuất liên hoàn trong phân xưởng',
        duration: 4.5,
        caption: 'Năng lực sản xuất hàng nghìn m³ mỗi tháng',
      },
      {
        name: 'Đoạn 3: Công nhân thao tác',
        hint: 'Đội ngũ kỹ sư và công nhân kiểm tra chất lượng',
        duration: 4.5,
        caption: 'Đội ngũ chuyên môn cao · Quy trình chuẩn hóa',
      },
      {
        name: 'Đoạn 4: Sản phẩm',
        hint: 'Các kiện hàng sẵn sàng xuất xưởng giao cho đối tác',
        duration: 4.5,
        caption: 'Đối tác tin cậy của các công trình trọng điểm',
      },
    ],
  }),

  buildStandardTemplate({
    id: 'tpl_product_showcase_16x9',
    name: 'Giới thiệu Sản phẩm Ván ép Phủ Phim / Nội thất',
    category: 'product',
    categoryLabel: 'Giới thiệu sản phẩm',
    description:
      'Làm nổi bật thông số kỹ thuật, lớp cốt gỗ và ứng dụng thực tế của từng dòng ván ép Thiện Linh.',
    aspectRatio: '16:9',
    introTitle: 'GIỚI THIỆU DÒNG SẢN PHẨM CHỦ LỰC',
    slots: [
      {
        name: 'Đoạn 1: Toàn cảnh sản phẩm',
        hint: 'Góc quay tổng thể lô ván ép mới xuất xưởng',
        duration: 4.0,
        caption: 'Ván ép Phủ Phim Thiện Linh · Keo WBP Phenolic',
      },
      {
        name: 'Đoạn 2: Cận cảnh lớp cốt gỗ',
        hint: 'Quay cạnh ván nhiều lớp, độ khít và bề mặt phim',
        duration: 4.5,
        caption: 'Cốt gỗ Bạch Đàn / Keo nguyên tấm · Chống tách lớp',
      },
      {
        name: 'Đoạn 3: Kiểm tra & Thử nghiệm',
        hint: 'Đo độ dày, kiểm tra chịu lực hoặc ngâm nước',
        duration: 4.5,
        caption: 'Đạt chuẩn tái sử dụng nhiều lần tại công trường',
      },
      {
        name: 'Đoạn 4: Hình ảnh bổ sung',
        hint: 'Đóng kiện đai thép hoặc ứng dụng thi công thực tế',
        duration: 4.0,
        caption: 'Đủ quy cách 12mm · 15mm · 18mm · 21mm',
      },
    ],
  }),

  buildStandardTemplate({
    id: 'tpl_production_process_16x9',
    name: 'Quy trình Sản xuất 4 Công đoạn Chuẩn Xuất khẩu',
    category: 'production',
    categoryLabel: 'Quy trình sản xuất',
    description:
      'Trình bày mạch lạc từng bước từ xử lý gỗ ván lạng, tráng keo, ép nóng đến kiểm định thành phẩm.',
    aspectRatio: '16:9',
    introTitle: 'QUY TRÌNH SẢN XUẤT CHUẨN CHẤT LƯỢNG THIỆN LINH',
    slots: [
      {
        name: 'Đoạn 1: Chọn lọc nguyên liệu',
        hint: 'Cảnh ván lạng được phân loại và sấy đạt độ ẩm chuẩn',
        duration: 4.5,
        caption: 'Bước 01 · Phân loại ván lạng & kiểm soát độ ẩm < 12%',
      },
      {
        name: 'Đoạn 2: Máy móc sản xuất (Tráng keo & Xếp lớp)',
        hint: 'Công đoạn tráng keo và xếp cốt chéo thớ',
        duration: 4.5,
        caption: 'Bước 02 · Tráng keo đồng đều & xếp lớp chéo thớ chịu lực',
      },
      {
        name: 'Đoạn 3: Ép nguội & Ép nhiệt cao áp',
        hint: 'Máy ép nhiệt thủy lực đang vận hành',
        duration: 4.5,
        caption: 'Bước 03 · Ép nhiệt 135°C tăng độ kết dính bền vững',
      },
      {
        name: 'Đoạn 4: Cắt cạnh & Kiểm tra thành phẩm',
        hint: 'Công nhân kiểm tra, đánh dấu và đóng kiện thành phẩm',
        duration: 4.5,
        caption: 'Bước 04 · Cắt chuẩn kích thước & nghiệm thu từng kiện',
      },
    ],
  }),

  buildStandardTemplate({
    id: 'tpl_tiktok_factory_9x16',
    name: 'TikTok / Reels: Một ngày tại Nhà máy Thiện Linh',
    category: 'tiktok',
    categoryLabel: 'Video ngắn TikTok/Reels',
    description:
      'Nhịp dựng nhanh 9:16 tối ưu cho TikTok, Facebook Reels và YouTube Shorts với chữ lớn dễ đọc trên điện thoại.',
    aspectRatio: '9:16',
    introDuration: 3.0,
    outroDuration: 4.0,
    introTitle: 'BÊN TRONG NHÀ MÁY THIỆN LINH',
    slots: [
      {
        name: 'Đoạn 1: Toàn cảnh nhà máy',
        hint: 'Cảnh mở đầu bắt mắt tại xưởng sản xuất',
        duration: 3.0,
        caption: 'Khám phá xưởng sản xuất Ván ép Thiện Linh',
      },
      {
        name: 'Đoạn 2: Máy móc sản xuất',
        hint: 'Cảnh máy vận hành tốc độ, nhịp nhàng',
        duration: 3.0,
        caption: 'Dây chuyền công suất lớn vận hành mỗi ngày',
      },
      {
        name: 'Đoạn 3: Công nhân thao tác',
        hint: 'Nhân sự kiểm tra bề mặt hoặc đóng đai kiện hàng',
        duration: 3.0,
        caption: 'Kiểm tra kỹ lưỡng trước khi xuất xưởng',
      },
      {
        name: 'Đoạn 4: Sản phẩm',
        hint: 'Cận cảnh tấm ván ép đẹp mắt',
        duration: 3.0,
        caption: 'Độ bền cao · Giá tận xưởng sản xuất',
      },
      {
        name: 'Đoạn 5: Hình ảnh bổ sung',
        hint: 'Xe hàng rời xưởng hoặc ảnh công trình',
        duration: 3.0,
        caption: 'Liên hệ ngay để nhận báo giá đại lý & công trình',
      },
    ],
  }),

  buildStandardTemplate({
    id: 'tpl_ads_b2b_9x16',
    name: 'Quảng cáo Ngắn B2B — Báo giá Tận Xưởng (9:16)',
    category: 'ads',
    categoryLabel: 'Video quảng cáo',
    description:
      'Video dọc 9:16 tập trung thu hút nhà thầu xây dựng và xưởng nội thất liên hệ đặt hàng qua Hotline.',
    aspectRatio: '9:16',
    introDuration: 3.0,
    outroDuration: 4.5,
    introTitle: 'NGUỒN VÁN ÉP GIÁ XƯỞNG CHO CÔNG TRÌNH',
    slots: [
      {
        name: 'Đoạn 1: Sản phẩm nổi bật',
        hint: 'Video cận cảnh chất lượng ván ép Thiện Linh',
        duration: 3.5,
        caption: 'Ván ép phủ phim & nội thất · Sẵn kho số lượng lớn',
      },
      {
        name: 'Đoạn 2: Máy móc & Năng lực xưởng',
        hint: 'Dây chuyền sản xuất đáp ứng tiến độ gấp',
        duration: 3.5,
        caption: 'Chủ động sản xuất · Đáp ứng tiến độ mọi dự án',
      },
      {
        name: 'Đoạn 3: Giao hàng & Hình ảnh bổ sung',
        hint: 'Xe tải / container bốc hàng đi công trình',
        duration: 3.5,
        caption: 'Giao hàng nhanh toàn quốc · Chiết khấu hấp dẫn',
      },
    ],
  }),

  buildStandardTemplate({
    id: 'tpl_brand_story_16x9',
    name: 'Video Thương hiệu — Uy tín Tạo Niềm tin',
    category: 'brand',
    categoryLabel: 'Video thương hiệu',
    description:
      'Truyền tải giá trị cốt lõi, cam kết chất lượng và dấu ấn thương hiệu Thiện Linh Plywood.',
    aspectRatio: '16:9',
    introTitle: 'THIỆN LINH PLYWOOD — CHẤT LƯỢNG TẠO UY TÍN',
    slots: [
      {
        name: 'Đoạn 1: Toàn cảnh nhà máy',
        hint: 'Không gian sản xuất chuyên nghiệp, quy củ',
        duration: 4.5,
        caption: 'Tâm huyết trong từng thớ gỗ',
      },
      {
        name: 'Đoạn 2: Công nhân thao tác',
        hint: 'Khoảnh khắc tập trung và tận tâm của người thợ',
        duration: 4.5,
        caption: 'Con người Thiện Linh — Tỉ mỉ và trách nhiệm',
      },
      {
        name: 'Đoạn 3: Sản phẩm hoàn thiện',
        hint: 'Thành phẩm sắc nét đạt tiêu chuẩn cao',
        duration: 4.5,
        caption: 'Cam kết đúng quy cách · Đúng chất lượng',
      },
      {
        name: 'Đoạn 4: Hình ảnh bổ sung',
        hint: 'Hình ảnh công trình hoặc đội ngũ đồng hành',
        duration: 4.5,
        caption: 'Đồng hành bền vững cùng mọi công trình Việt',
      },
    ],
  }),
];
