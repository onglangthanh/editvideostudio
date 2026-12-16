import { SUPER_PLATFORMS, SuperCompositionPlanItem, SuperPlatformPost } from './types';

function csvEscape(value: string | number | undefined): string {
  const raw = String(value ?? '').replace(/\r\n/g, '\n');
  if (/[",\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function formatSinglePlatformPostCopy(
  post: SuperPlatformPost,
  options?: { includeTitle?: boolean; includeHook?: boolean; includeHashtags?: boolean }
): string {
  const parts: string[] = [];
  if (options?.includeTitle !== false && post.title.trim()) {
    parts.push(post.title.trim());
  }
  if (options?.includeHook !== false && post.hook.trim()) {
    parts.push(post.hook.trim());
  }
  if (post.description.trim()) {
    parts.push(post.description.trim());
  }
  if (post.cta.trim()) {
    parts.push(post.cta.trim());
  }
  if (options?.includeHashtags !== false && post.hashtags.length > 0) {
    parts.push(post.hashtags.join(' '));
  }
  return parts.join('\n\n');
}

export function buildSingleVideoPostsText(
  plan: SuperCompositionPlanItem,
  posts: SuperPlatformPost[]
): string {
  const lines: string[] = [];
  lines.push(`VIDEO #${plan.index}: ${plan.outputName}.mp4 (${plan.totalDuration.toFixed(1)}s)`);
  lines.push(`Thông điệp: ${plan.messageTitle} — ${plan.coreMessage}`);
  lines.push(
    `Phân bổ cảnh: BRAND ${plan.groupCounts.brand} | B-ROLL ${plan.groupCounts.broll} | PRODUCT ${plan.groupCounts.product} | PRODUCTION ${plan.groupCounts.production}`
  );
  lines.push('============================================================');

  if (posts.length === 0) {
    lines.push('(Chưa tạo bài đăng AI cho video này)');
  } else {
    for (const p of posts) {
      const platLabel =
        SUPER_PLATFORMS.find((sp) => sp.id === p.platform)?.label || p.platform;
      const statusLabel =
        p.reviewStatus === 'approved'
          ? 'Đã duyệt'
          : p.reviewStatus === 'needs_edit'
          ? 'Cần chỉnh sửa'
          : 'Chờ duyệt';
      lines.push('');
      lines.push(`>>> NỀN TẢNG: ${platLabel}${p.angleLabel ? ` · Góc viết: ${p.angleLabel}` : ''} [${statusLabel}]`);
      lines.push('--- BẢN COPY ĐĂNG NGAY ---');
      lines.push(formatSinglePlatformPostCopy(p));
      lines.push('---------------------------');
    }
  }
  return lines.join('\n');
}

export function buildMultiPlatformTextBundle(
  plans: SuperCompositionPlanItem[],
  postsByPlanId: Record<string, SuperPlatformPost[]>
): string {
  const sections: string[] = [];
  for (const plan of plans) {
    const posts = postsByPlanId[plan.planId] || [];
    sections.push(buildSingleVideoPostsText(plan, posts));
    sections.push('');
  }
  return sections.join('\n');
}

export function buildMultiPlatformCsvBundle(
  plans: SuperCompositionPlanItem[],
  postsByPlanId: Record<string, SuperPlatformPost[]>
): string {
  const headers = [
    'STT Video',
    'Tên File MP4',
    'Thời lượng (s)',
    'Thông điệp',
    'Nền tảng',
    'Góc viết',
    'Trạng thái duyệt',
    'Tiêu đề',
    'Hook mở đầu',
    'Thân bài',
    'CTA',
    'Hashtags',
    'Nội dung gộp sẵn sàng đăng',
  ];

  const rows: string[] = [headers.map(csvEscape).join(',')];

  for (const plan of plans) {
    const posts = postsByPlanId[plan.planId] || [];
    if (posts.length === 0) {
      rows.push(
        [
          plan.index,
          `${plan.outputName}.mp4`,
          plan.totalDuration.toFixed(1),
          plan.messageTitle,
          '',
          '',
          'Chưa tạo',
          '',
          '',
          '',
          '',
          '',
          '',
        ]
          .map(csvEscape)
          .join(',')
      );
      continue;
    }

    for (const p of posts) {
      const platLabel =
        SUPER_PLATFORMS.find((sp) => sp.id === p.platform)?.label || p.platform;
      const statusLabel =
        p.reviewStatus === 'approved'
          ? 'Đã duyệt'
          : p.reviewStatus === 'needs_edit'
          ? 'Cần sửa'
          : 'Chờ duyệt';

      rows.push(
        [
          plan.index,
          `${plan.outputName}.mp4`,
          plan.totalDuration.toFixed(1),
          plan.messageTitle,
          platLabel,
          p.angleLabel || '',
          statusLabel,
          p.title,
          p.hook,
          p.description,
          p.cta,
          p.hashtags.join(' '),
          formatSinglePlatformPostCopy(p),
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }

  // UTF-8 BOM for clean Vietnamese rendering in Microsoft Excel
  return `\uFEFF${rows.join('\r\n')}`;
}

export function buildMultiPlatformJsonBundle(
  plans: SuperCompositionPlanItem[],
  postsByPlanId: Record<string, SuperPlatformPost[]>
): string {
  const payload = plans.map((plan) => ({
    index: plan.index,
    outputName: `${plan.outputName}.mp4`,
    durationSec: plan.totalDuration,
    aspectRatio: plan.aspectRatio,
    messageTitle: plan.messageTitle,
    coreMessage: plan.coreMessage,
    profileName: plan.profile.name,
    groupCounts: plan.groupCounts,
    scenes: plan.scenes.map((s) => ({
      slot: s.slotIndex + 1,
      role: s.narrativeRole,
      group: s.resolvedGroup,
      video: s.assetName,
      durationSec: s.durationSec,
    })),
    posts: (postsByPlanId[plan.planId] || []).map((p) => ({
      ...p,
      copyReadyText: formatSinglePlatformPostCopy(p),
    })),
  }));
  return JSON.stringify(payload, null, 2);
}
