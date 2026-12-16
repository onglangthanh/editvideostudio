import { MotionLegacyDisposition, MotionTitleTemplate } from '../types';

export interface LegacyAuditEntry {
  disposition: MotionLegacyDisposition;
  note: string;
}

export const LEGACY_AUDIT_BY_ID: Record<string, LegacyAuditEntry> = {
  // ======================== LOWER THIRDS (15) ========================
  'lt-corp-executive-slate': {
    disposition: 'keep',
    note: 'Cấu trúc 4 layer phối hợp mask_reveal + scale_overshoot + stagger rõ ràng, giữ nguyên làm chuẩn Corporate.',
  },
  'lt-corp-blueprint-trim': {
    disposition: 'keep',
    note: '5 layer Trim Path kết hợp tracking và wipe mạch lạc, đáp ứng tốt cả 3 tỷ lệ khung hình.',
  },
  'lt-corp-split-ribbon': {
    disposition: 'upgrade',
    note: 'Cần bổ sung light_sweep nhẹ ở pha Hold và tinh chỉnh độ trễ exit mượt hơn.',
  },
  'lt-bcast-news-wipe': {
    disposition: 'keep',
    note: '5 layer chuẩn truyền hình với scale_overshoot và wipe đối xứng, giữ nguyên.',
  },
  'lt-bcast-studio-angle': {
    disposition: 'keep',
    note: 'Góc nghiêng Broadcast rõ nét, timing tách lớp tốt giữa badge và tiêu đề.',
  },
  'lt-bcast-telemetry-band': {
    disposition: 'upgrade',
    note: 'Nâng cấp thêm stagger_mode theo ký tự cho dải nhãn phụ và chuyển sang Split Screen rõ rệt hơn.',
  },
  'lt-min-nordic-hairline': {
    disposition: 'keep',
    note: 'Tối giản Bắc Âu 3 layer sắc nét, line_draw + mask_reveal chuẩn mực.',
  },
  'lt-min-serif-tracking': {
    disposition: 'upgrade',
    note: 'Chỉ có 3 layer cơ bản và phụ thuộc fade; nên nâng cấp thêm blur_reveal hoặc mask_reveal chữ.',
  },
  'lt-min-pill-morph': {
    disposition: 'keep',
    note: 'Có shape_morph + parallax + stagger tạo nhịp độ hiện đại, giữ nguyên.',
  },
  'lt-edit-magazine-curtain': {
    disposition: 'keep',
    note: 'Cấu trúc tạp chí Centered kết hợp geometric_assembly sắc nét.',
  },
  'lt-edit-ink-block': {
    disposition: 'redesign',
    note: 'Bố cục Horizontal block 4 layer quá gần lt-corp-executive-slate, cần thiết kế lại theo Asymmetric Framed Editorial.',
  },
  'lt-tech-hud-scan': {
    disposition: 'keep',
    note: '5 layer HUD Technology đa kỹ thuật (trim_path + geometric_assembly + mask_reveal), đạt chuẩn.',
  },
  'lt-tech-parallax-glass': {
    disposition: 'keep',
    note: 'Signature 5 layer kết hợp rotation_reveal + parallax kính mờ xuất sắc.',
  },
  'lt-cine-anamorphic-sweep': {
    disposition: 'upgrade',
    note: 'Cần bổ sung 2 thanh letterbox hoặc đường chỉ mảnh phụ trợ để tăng chiều sâu điện ảnh.',
  },
  'lt-cine-matte-plate': {
    disposition: 'keep',
    note: '5 layer matte plate cân đối, phối hợp mask_reveal và line_draw tốt.',
  },

  // ======================== TITLE SEQUENCES (15) ========================
  'ts-kin-word-cascade': {
    disposition: 'keep',
    note: 'Kinetic Typography xếp tầng nhịp nhàng theo từ, giữ nguyên.',
  },
  'ts-kin-diagonal-velocity': {
    disposition: 'upgrade',
    note: 'Tên gọi Diagonal nhưng góc nghiêng và path_motion chưa đủ mạnh; cần nâng cấp sang path_motion + directional_motion.',
  },
  'ts-kin-letter-matrix': {
    disposition: 'keep',
    note: 'Hiệu ứng ma trận chữ kết hợp parallax + stagger tách bạch, giữ nguyên.',
  },
  'ts-mask-horizon-slot': {
    disposition: 'upgrade',
    note: '3 layer hơi mỏng ở pha Hold; nên nâng cấp thêm parallax nhẹ hoặc phụ đề thứ 2.',
  },
  'ts-mask-shutter-wipe': {
    disposition: 'keep',
    note: '5 layer Stacked kết hợp wipe + mask_reveal đa lớp ấn tượng.',
  },
  'ts-mask-radial-iris': {
    disposition: 'keep',
    note: 'Sử dụng radial_iris + trim_path độc đáo, không trùng bố cục với mẫu khác.',
  },
  'ts-split-bifold-center': {
    disposition: 'keep',
    note: 'Split Screen đối xứng trung tâm chuẩn Swiss Graphic Design.',
  },
  'ts-split-asymmetric-showcase': {
    disposition: 'keep',
    note: '5 layer bất đối xứng đa chuyển động, phân cấp thị giác rõ.',
  },
  'ts-split-dual-track': {
    disposition: 'remove',
    note: 'Trùng lặp cấu trúc Split Screen 4 layer với ts-split-bifold-center; đề xuất loại bỏ sau khi thay bằng mẫu Batch mới.',
  },
  'ts-geo-morph-diamond': {
    disposition: 'keep',
    note: 'Biến hình shape_morph hình thoi kết hợp scale_overshoot nổi bật.',
  },
  'ts-geo-concentric-orbit': {
    disposition: 'keep',
    note: '4 layer quỹ đạo đồng tâm với trim_path + rotation_reveal tinh tế.',
  },
  'ts-geo-isometric-corners': {
    disposition: 'keep',
    note: '4 góc lắp ráp geometric_assembly cân đối trên mọi tỷ lệ.',
  },
  'ts-edit-chapter-card': {
    disposition: 'redesign',
    note: 'Nên tái cấu trúc sang nhóm Transitions & Section (Chapter Divider) hoặc làm mới bố cục Asymmetric.',
  },
  'ts-edit-quote-callout': {
    disposition: 'redesign',
    note: 'Nội dung là Pull-Quote; cần thiết kế lại chuyên sâu và chuyển chuẩn sang nhóm Quote & Statement.',
  },
  'ts-cine-epic-sweep': {
    disposition: 'upgrade',
    note: '3 layer đơn giản phụ thuộc tracking + cinematic_fade; cần nâng cấp thêm blur_reveal và vệt light_sweep động.',
  },

  // ======================== OPENING / INTRO (15) ========================
  'op-logo-light-sweep': {
    disposition: 'keep',
    note: 'Signature Logo Reveal với trim_path + light_sweep đạt thẩm mỹ Luxury cao.',
  },
  'op-logo-orbit-convergence': {
    disposition: 'keep',
    note: '4 layer quỹ đạo chéo Diagonal hội tụ logo rất khác biệt.',
  },
  'op-logo-shutter-iris': {
    disposition: 'keep',
    note: 'Cơ chế đóng mở màn trập iris kết hợp stagger chuẩn mực.',
  },
  'op-geo-quad-lock': {
    disposition: 'keep',
    note: '5 layer lắp ghép khối vuông chặt chẽ, nhịp chuyển động chắc.',
  },
  'op-geo-hex-lattice': {
    disposition: 'keep',
    note: 'Lưới lục giác geometric_assembly + rotation_reveal rõ cá tính.',
  },
  'op-geo-aperture-build': {
    disposition: 'upgrade',
    note: 'Cần nâng cấp thêm geometric_collapse ở pha OUT để chu trình vào/ra đồng bộ.',
  },
  'op-type-kinetic-stamp': {
    disposition: 'keep',
    note: 'Typography Opening đóng dấu dứt khoát bằng scale_overshoot + wipe.',
  },
  'op-type-tracking-curtain': {
    disposition: 'keep',
    note: '4 layer màn kéo split_panel + tracking mở rộng mượt mà.',
  },
  'op-type-split-wordmark': {
    disposition: 'upgrade',
    note: 'Chỉ 3 layer; nâng cấp thêm khung trim_path phụ và stagger chữ cái.',
  },
  'op-cine-golden-flare': {
    disposition: 'redesign',
    note: 'Chỉ dùng duy nhất cinematic_fade cho cả 3 layer — thiếu chiều sâu choreography, cần thiết kế lại.',
  },
  'op-cine-parallax-horizon': {
    disposition: 'keep',
    note: '4 layer parallax đường chân trời tạo chiều sâu không gian tốt.',
  },
  'op-cine-curtain-lift': {
    disposition: 'keep',
    note: 'Nâng màn kết hợp rotation_reveal nhẹ, nhịp chậm điện ảnh tốt.',
  },
  'op-corp-executive-monogram': {
    disposition: 'upgrade',
    note: 'Khá gần op-corp-precision-trim; cần nâng cấp khung monogram thành Framed Luxury khác biệt hơn.',
  },
  'op-corp-precision-trim': {
    disposition: 'keep',
    note: '4 layer Trim Path chính xác cho nhận diện doanh nghiệp.',
  },
  'op-corp-diagonal-ribbon': {
    disposition: 'keep',
    note: '5 layer dải chéo Diagonal năng động, không trùng lặp.',
  },

  // ======================== ENDING / OUTRO (15) ========================
  'ed-logo-curtain-signoff': {
    disposition: 'keep',
    note: 'Signature 4 layer đóng màn logo mượt mà và dứt khoát.',
  },
  'ed-logo-concentric-lockout': {
    disposition: 'keep',
    note: 'Vòng đồng tâm kết hợp shape_morph + rotation_reveal ấn tượng.',
  },
  'ed-logo-clean-white-fade': {
    disposition: 'remove',
    note: 'Quá đơn giản (chủ yếu fade + line_draw), trùng vai trò tối giản với ed-sig-foil-divider.',
  },
  'ed-contact-grid-card': {
    disposition: 'keep',
    note: '7 layer bảng thông tin liên hệ đầy đủ, phân cấp tốt trên 16:9 và 9:16.',
  },
  'ed-contact-split-directory': {
    disposition: 'keep',
    note: 'Danh bạ chia cột rõ ràng, dễ đọc cho video doanh nghiệp.',
  },
  'ed-contact-floating-minimal': {
    disposition: 'upgrade',
    note: 'Nên bổ sung holdMotion float nhẹ và tách stagger các dòng liên hệ.',
  },
  'ed-cta-elastic-subscribe': {
    disposition: 'keep',
    note: 'Nút CTA đàn hồi back/elastic + shape_morph bắt mắt.',
  },
  'ed-cta-arrow-callout': {
    disposition: 'keep',
    note: 'Kêu gọi hành động kèm mũi tên trim_path định hướng tốt.',
  },
  'ed-cta-dual-endscreen': {
    disposition: 'keep',
    note: '5 layer Endscreen 2 khung gợi ý video chuẩn YouTube.',
  },
  'ed-sig-handcrafted-serif': {
    disposition: 'keep',
    note: 'Chữ ký serif thủ công kết hợp trim_path thanh lịch.',
  },
  'ed-sig-atelier-crest': {
    disposition: 'keep',
    note: '4 layer huy hiệu Luxury đối xứng cân bằng.',
  },
  'ed-sig-foil-divider': {
    disposition: 'upgrade',
    note: '3 layer hơi đơn điệu; cần nâng cấp thêm đường viền đôi và tracking OUT.',
  },
  'ed-cine-credit-roll': {
    disposition: 'redesign',
    note: 'Chỉ có 2 layer cinematic_fade + stagger đơn giản; cần thiết kế lại dạng multi-column credit chuẩn điện ảnh.',
  },
  'ed-cine-shutter-iris': {
    disposition: 'upgrade',
    note: 'Cần nâng cấp thêm vòng khẩu độ thứ 2 và hiệu ứng blur_reveal nhẹ khi khép.',
  },
  'ed-cine-blur-dissolve': {
    disposition: 'remove',
    note: 'Chỉ 2 layer fade đơn thuần thiếu chuyển động hình học; đề xuất loại bỏ và thay bằng mẫu Signature mới.',
  },
};

export function applyLegacyAuditMetadata(template: MotionTitleTemplate): MotionTitleTemplate {
  const entry = LEGACY_AUDIT_BY_ID[template.id];
  if (!entry) return template;
  return {
    ...template,
    legacyDisposition: template.legacyDisposition ?? entry.disposition,
    legacyAuditNote: template.legacyAuditNote ?? entry.note,
  };
}

export function summarizeLegacyAudit(templates: MotionTitleTemplate[]): {
  totalAudited: number;
  keep: number;
  upgrade: number;
  redesign: number;
  remove: number;
} {
  let keep = 0;
  let upgrade = 0;
  let redesign = 0;
  let remove = 0;
  for (const t of templates) {
    const d = t.legacyDisposition ?? LEGACY_AUDIT_BY_ID[t.id]?.disposition;
    if (!d) continue;
    if (d === 'keep') keep++;
    else if (d === 'upgrade') upgrade++;
    else if (d === 'redesign') redesign++;
    else if (d === 'remove') remove++;
  }
  return {
    totalAudited: keep + upgrade + redesign + remove,
    keep,
    upgrade,
    redesign,
    remove,
  };
}
