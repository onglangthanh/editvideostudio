import { computeBatchVideoDurations } from './batchCompiler';
import { FOOTAGE_GROUP_LABELS, ProductionPlanSnapshot } from './types';

function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

function triggerPngDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

interface VideoBlockLayout {
  index: number;
  height: number;
}

export async function renderProductionPlanPngPages(
  snapshot: ProductionPlanSnapshot
): Promise<Array<{ filename: string; blob: Blob }>> {
  const now = new Date();
  const yyyymmdd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}${String(now.getDate()).padStart(2, '0')}`;
  const baseFilename = `Batch_Production_Plan_${yyyymmdd}`;

  const pageWidth = 1600;
  const paddingX = 48;
  const contentWidth = pageWidth - paddingX * 2;
  const headerHeight = 250;
  const maxPageHeight = 6800;

  // Precompute block height per video
  const layouts: VideoBlockLayout[] = snapshot.videos.map((v, idx) => {
    const rows = Math.max(1, v.scenes.length);
    const height = 168 + rows * 34 + 36;
    return { index: idx, height };
  });

  // Paginate cleanly so no video block is split across two canvases
  const pages: Array<{ indices: number[]; includeHeader: boolean; height: number }> = [];
  let currentIndices: number[] = [];
  let currentY = headerHeight + 24;
  let isFirstPage = true;

  for (const lay of layouts) {
    if (
      currentIndices.length > 0 &&
      currentY + lay.height + 48 > maxPageHeight
    ) {
      pages.push({
        indices: currentIndices,
        includeHeader: isFirstPage,
        height: currentY + 48,
      });
      isFirstPage = false;
      currentIndices = [];
      currentY = 110;
    }
    currentIndices.push(lay.index);
    currentY += lay.height + 24;
  }

  if (currentIndices.length > 0 || pages.length === 0) {
    pages.push({
      indices: currentIndices,
      includeHeader: isFirstPage,
      height: Math.max(460, currentY + 48),
    });
  }

  const results: Array<{ filename: string; blob: Blob }> = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const canvas = document.createElement('canvas');
    canvas.width = pageWidth;
    canvas.height = page.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    // Background
    ctx.fillStyle = '#0B0C0E';
    ctx.fillRect(0, 0, pageWidth, page.height);

    let cursorY = 40;

    if (page.includeHeader) {
      // Top Gold Accent Bar
      ctx.fillStyle = '#D4A359';
      drawRoundedRect(ctx, paddingX, cursorY, 8, 56, 4);
      ctx.fill();

      ctx.fillStyle = '#E4B872';
      ctx.font = '600 15px Inter, system-ui, sans-serif';
      ctx.fillText('KẾ HOẠCH SẢN XUẤT VIDEO HÀNG LOẠT (PRODUCTION PLAN)', paddingX + 22, cursorY + 18);

      ctx.fillStyle = '#F5F5F7';
      ctx.font = '700 30px Inter, system-ui, sans-serif';
      ctx.fillText(
        truncateText(ctx, snapshot.batchName || 'Dự án Batch', contentWidth - 280),
        paddingX + 22,
        cursorY + 52
      );

      ctx.fillStyle = '#9CA3AF';
      ctx.font = '400 14px Inter, system-ui, sans-serif';
      const dateStr = new Date(snapshot.createdAt).toLocaleString('vi-VN');
      ctx.fillText(`Ngày lập kế hoạch: ${dateStr}`, pageWidth - paddingX - 280, cursorY + 26);
      ctx.fillText(
        `Trang ${pIdx + 1}/${pages.length}`,
        pageWidth - paddingX - 280,
        cursorY + 50
      );

      cursorY += 84;

      // 5 KPI Cards
      const kpis = [
        { label: 'Tổng số Video', val: `${snapshot.totalVideos} video`, color: '#E4B872' },
        {
          label: 'Tổng thời lượng',
          val: `${snapshot.totalDurationSec.toFixed(1)} giây`,
          color: '#38BDF8',
        },
        {
          label: 'Tỷ lệ & Phân giải',
          val: `${snapshot.aspectRatioSummary} · ${snapshot.resolutionSummary}`,
          color: '#F5F5F7',
        },
        {
          label: 'Dung lượng dự kiến',
          val: formatBytesHuman(snapshot.estimatedTotalSizeBytes),
          color: '#A78BFA',
        },
        {
          label: 'Kiểm tra tài nguyên',
          val:
            snapshot.errorCount > 0
              ? `${snapshot.errorCount} lỗi · ${snapshot.warningCount} cảnh báo`
              : snapshot.warningCount > 0
              ? `Đạt · ${snapshot.warningCount} cảnh báo`
              : '100% Đạt chuẩn',
          color:
            snapshot.errorCount > 0
              ? '#FB7185'
              : snapshot.warningCount > 0
              ? '#FBBF24'
              : '#34D399',
        },
      ];

      const gap = 16;
      const cardW = (contentWidth - gap * (kpis.length - 1)) / kpis.length;
      for (let i = 0; i < kpis.length; i++) {
        const kx = paddingX + i * (cardW + gap);
        ctx.fillStyle = '#13161E';
        drawRoundedRect(ctx, kx, cursorY, cardW, 88, 12);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#9CA3AF';
        ctx.font = '500 13px Inter, system-ui, sans-serif';
        ctx.fillText(kpis[i].label, kx + 16, cursorY + 30);

        ctx.fillStyle = kpis[i].color;
        ctx.font = '700 20px Inter, system-ui, sans-serif';
        ctx.fillText(
          truncateText(ctx, kpis[i].val, cardW - 32),
          kx + 16,
          cursorY + 62
        );
      }

      cursorY += 120;
    } else {
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '600 16px Inter, system-ui, sans-serif';
      ctx.fillText(
        `${snapshot.batchName} — Trang ${pIdx + 1}/${pages.length}`,
        paddingX,
        cursorY + 22
      );
      cursorY += 54;
    }

    // Video Blocks
    for (const vIdx of page.indices) {
      const video = snapshot.videos[vIdx];
      const breakdown = snapshot.videoBreakdowns[vIdx];
      const durations = computeBatchVideoDurations(video);
      const rows = Math.max(1, video.scenes.length);
      const blockHeight = 168 + rows * 34 + 36;

      ctx.fillStyle = '#13161E';
      drawRoundedRect(ctx, paddingX, cursorY, contentWidth, blockHeight, 14);
      ctx.fill();
      ctx.strokeStyle =
        breakdown.errorCount > 0
          ? 'rgba(244,63,94,0.45)'
          : breakdown.warningCount > 0
          ? 'rgba(245,158,11,0.35)'
          : 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Block Header
      ctx.fillStyle = '#E4B872';
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillText(video.code, paddingX + 20, cursorY + 34);

      ctx.fillStyle = '#F5F5F7';
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      ctx.fillText(
        truncateText(ctx, `${video.name}  (${breakdown.outputFilename})`, 760),
        paddingX + 128,
        cursorY + 34
      );

      ctx.fillStyle = '#9CA3AF';
      ctx.font = '500 14px Inter, system-ui, sans-serif';
      const rightMeta = `${durations.totalDuration.toFixed(1)}s · ${video.aspectRatio} · ${video.exportResolution.toUpperCase()} · ~${formatBytesHuman(
        breakdown.estimatedSizeBytes
      )}`;
      ctx.fillText(rightMeta, pageWidth - paddingX - 360, cursorY + 34);

      // Track Summary Grid (2 lines)
      ctx.fillStyle = '#1A1E29';
      drawRoundedRect(ctx, paddingX + 20, cursorY + 52, contentWidth - 40, 62, 8);
      ctx.fill();

      ctx.fillStyle = '#D1D5DB';
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      ctx.fillText(
        truncateText(
          ctx,
          `Intro: ${breakdown.introLabel}   |   Title: ${breakdown.titleLabel}   |   Overlay: ${breakdown.overlaySummary}`,
          contentWidth - 72
        ),
        paddingX + 34,
        cursorY + 77
      );
      ctx.fillText(
        truncateText(
          ctx,
          `Outro: ${breakdown.outroLabel}   |   Voice: ${breakdown.voiceSummary}   |   Nhạc: ${breakdown.musicSummary}   |   LUT: ${breakdown.lutLabel}`,
          contentWidth - 72
        ),
        paddingX + 34,
        cursorY + 101
      );

      // Scene Table Header
      const tableY = cursorY + 132;
      ctx.fillStyle = '#0B0C0E';
      drawRoundedRect(ctx, paddingX + 20, tableY, contentWidth - 40, 30, 6);
      ctx.fill();

      ctx.fillStyle = '#9CA3AF';
      ctx.font = '600 12.5px Inter, system-ui, sans-serif';
      ctx.fillText('STT', paddingX + 34, tableY + 20);
      ctx.fillText('Tên Footage / Cảnh', paddingX + 95, tableY + 20);
      ctx.fillText('Nhóm', paddingX + 640, tableY + 20);
      ctx.fillText('In → Out', paddingX + 820, tableY + 20);
      ctx.fillText('Thời lượng', paddingX + 1040, tableY + 20);
      ctx.fillText('Chuyển cảnh', paddingX + 1230, tableY + 20);

      if (video.scenes.length === 0) {
        ctx.fillStyle = '#FB7185';
        ctx.font = '500 13px Inter, system-ui, sans-serif';
        ctx.fillText('Chưa có cảnh Main Video nào.', paddingX + 34, tableY + 54);
      } else {
        for (let sIdx = 0; sIdx < video.scenes.length; sIdx++) {
          const sc = video.scenes[sIdx];
          const ry = tableY + 34 + sIdx * 34;
          if (sIdx % 2 === 1) {
            ctx.fillStyle = 'rgba(255,255,255,0.02)';
            ctx.fillRect(paddingX + 20, ry, contentWidth - 40, 32);
          }

          ctx.fillStyle = '#E4B872';
          ctx.font = '600 13px Inter, system-ui, sans-serif';
          ctx.fillText(`#${sIdx + 1}`, paddingX + 34, ry + 21);

          ctx.fillStyle = sc.sourceAssetId ? '#F5F5F7' : '#FB7185';
          ctx.font = '500 13px Inter, system-ui, sans-serif';
          ctx.fillText(
            truncateText(ctx, sc.sourceName || 'Thiếu nguồn', 515),
            paddingX + 95,
            ry + 21
          );

          ctx.fillStyle = '#9CA3AF';
          ctx.fillText(
            FOOTAGE_GROUP_LABELS[sc.footageGroup] || 'Chưa phân nhóm',
            paddingX + 640,
            ry + 21
          );

          ctx.fillStyle = '#D1D5DB';
          ctx.fillText(
            `${sc.inPoint.toFixed(1)}s → ${sc.outPoint.toFixed(1)}s`,
            paddingX + 820,
            ry + 21
          );

          ctx.fillStyle = '#38BDF8';
          ctx.fillText(`${sc.duration.toFixed(2)}s`, paddingX + 1040, ry + 21);

          ctx.fillStyle = '#A78BFA';
          ctx.fillText(
            sc.transitionIn === 'none'
              ? 'Cắt thẳng'
              : `${sc.transitionIn} (${sc.transitionDuration.toFixed(1)}s)`,
            paddingX + 1230,
            ry + 21
          );
        }
      }

      cursorY += blockHeight + 24;
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Không thể xuất ảnh PNG.'))),
        'image/png'
      );
    });

    const filename =
      pages.length === 1
        ? `${baseFilename}.png`
        : `${baseFilename}_Trang${pIdx + 1}.png`;
    results.push({ filename, blob });
  }

  return results;
}

export async function downloadProductionPlanPng(
  snapshot: ProductionPlanSnapshot
): Promise<number> {
  const files = await renderProductionPlanPngPages(snapshot);
  for (let i = 0; i < files.length; i++) {
    triggerPngDownload(files[i].blob, files[i].filename);
  }
  return files.length;
}
