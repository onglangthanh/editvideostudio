import React from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { BatchVideoItem } from '../batch-studio/types';
import {
  MOTION_OVERLAY_CHOICE_PREFIX,
  TITLE_OVERLAY_CHOICE_PREFIX,
} from '../profile-system/overlayTemplateResolver';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';

interface BatchConfirmSummaryModalProps {
  open: boolean;
  videos: BatchVideoItem[];
  onClose: () => void;
}

interface VideoLayerSummary {
  titleCount: number;
  overlayCount: number;
  motionTitleCount: number;
  motionGraphicCount: number;
  motionTotal: number;
}

function summarizeVideoComposition(
  video: BatchVideoItem,
  universalKindById: Map<string, 'motion_title' | 'motion_graphic'>
): VideoLayerSummary {
  const extraTextCount = (video.extraCustomClips || []).filter(
    (c) => c.type === 'text' && c.trackId === 'track_text'
  ).length;

  let classicTitleInOverlays = 0;
  let overlayCount = 0;
  let motionTitleCount = 0;
  let motionGraphicCount = 0;

  for (const ov of video.overlays) {
    if (!ov.enabled) continue;
    if (ov.templateInstance) {
      if (ov.templateInstance.assetType === 'motion_graphic') {
        motionGraphicCount += 1;
      } else {
        motionTitleCount += 1;
      }
      continue;
    }
    if (ov.choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
      const id = ov.choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
      const kind = universalKindById.get(id);
      if (kind === 'motion_graphic') {
        motionGraphicCount += 1;
      } else {
        motionTitleCount += 1;
      }
      continue;
    }
    if (ov.choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)) {
      classicTitleInOverlays += 1;
      continue;
    }
    overlayCount += 1;
  }

  const titleCount =
    (video.title.enabled ? 1 : 0) + extraTextCount + classicTitleInOverlays;

  return {
    titleCount,
    overlayCount,
    motionTitleCount,
    motionGraphicCount,
    motionTotal: motionTitleCount + motionGraphicCount,
  };
}

const PRESENT_CELL_CLS =
  'bg-blue-600/25 border-blue-400/55 text-blue-100';
const MISSING_CELL_CLS =
  'bg-yellow-500/25 border-yellow-400/55 text-yellow-100';

export const BatchConfirmSummaryModal: React.FC<BatchConfirmSummaryModalProps> = ({
  open,
  videos,
  onClose,
}) => {
  if (!open || videos.length === 0) return null;

  const universalKindById = new Map<string, 'motion_title' | 'motion_graphic'>();
  try {
    for (const tpl of listAllUniversalTemplates(true)) {
      const isGraphic =
        tpl.assetType === 'motion_graphic' || tpl.kind === 'motion_graphic';
      universalKindById.set(
        tpl.metadata.id,
        isGraphic ? 'motion_graphic' : 'motion_title'
      );
    }
  } catch {
    // ignore
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[84vh] flex flex-col rounded-2xl bg-[#101218] border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#14161B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold text-[#F5F5F7] truncate">
              Tóm tắt thành phần {videos.length} video vừa nạp
            </h3>
            <div className="hidden sm:flex items-center gap-2 ml-2 text-[10.5px]">
              <span className="px-1.5 py-0.5 rounded border bg-blue-600/25 border-blue-400/55 text-blue-100">
                Có
              </span>
              <span className="px-1.5 py-0.5 rounded border bg-yellow-500/25 border-yellow-400/55 text-yellow-100">
                Không có
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact One-Row-Per-Video Table */}
        <div className="flex-1 overflow-auto p-3">
          <table className="w-full text-left border-separate border-spacing-y-1 text-[11px]">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-[#9CA3AF]">
                <th className="px-2 py-1 font-semibold whitespace-nowrap">Video</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">Title</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">Overlay</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">Motion Asset</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">Intro</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">Outro</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">Nhạc nền</th>
                <th className="px-1.5 py-1 font-semibold whitespace-nowrap text-center">LUTs</th>
              </tr>
            </thead>
            <tbody>
              {videos.map((v, idx) => {
                const sum = summarizeVideoComposition(v, universalKindById);
                return (
                  <tr
                    key={v.id}
                    className="bg-[#0B0C0E] hover:bg-white/[0.03]"
                  >
                    <td className="px-2 py-1.5 rounded-l-lg border-y border-l border-white/10 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular font-bold text-white">
                          V{String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-[10px] text-[#9CA3AF] font-mono-tabular">
                          {v.aspectRatio}
                        </span>
                      </div>
                    </td>

                    <td className="px-1 py-1 border-y border-white/10 text-center whitespace-nowrap">
                      <span
                        className={`inline-block w-full px-2 py-1 rounded border font-mono-tabular font-semibold ${
                          sum.titleCount > 0 ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {sum.titleCount > 0 ? `${sum.titleCount} lớp` : 'Không'}
                      </span>
                    </td>

                    <td className="px-1 py-1 border-y border-white/10 text-center whitespace-nowrap">
                      <span
                        className={`inline-block w-full px-2 py-1 rounded border font-mono-tabular font-semibold ${
                          sum.overlayCount > 0 ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {sum.overlayCount > 0 ? `${sum.overlayCount} lớp` : 'Không'}
                      </span>
                    </td>

                    <td className="px-1 py-1 border-y border-white/10 text-center whitespace-nowrap">
                      <span
                        title={`Title Animation: ${sum.motionTitleCount} · Motion Graphic: ${sum.motionGraphicCount}`}
                        className={`inline-block w-full px-2 py-1 rounded border font-mono-tabular font-semibold ${
                          sum.motionTotal > 0 ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {sum.motionTotal > 0
                          ? `T:${sum.motionTitleCount} · G:${sum.motionGraphicCount}`
                          : 'T:0 · G:0'}
                      </span>
                    </td>

                    <td className="px-1 py-1 border-y border-white/10 text-center whitespace-nowrap">
                      <span
                        title={v.intro.enabled ? v.intro.label : 'Không có Intro'}
                        className={`inline-block w-full max-w-[110px] truncate px-2 py-1 rounded border font-semibold ${
                          v.intro.enabled ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {v.intro.enabled ? 'Có' : 'Không'}
                      </span>
                    </td>

                    <td className="px-1 py-1 border-y border-white/10 text-center whitespace-nowrap">
                      <span
                        title={v.outro.enabled ? v.outro.label : 'Không có Outro'}
                        className={`inline-block w-full max-w-[110px] truncate px-2 py-1 rounded border font-semibold ${
                          v.outro.enabled ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {v.outro.enabled ? 'Có' : 'Không'}
                      </span>
                    </td>

                    <td className="px-1 py-1 border-y border-white/10 text-center whitespace-nowrap">
                      <span
                        title={v.music.enabled ? v.music.label : 'Không có Nhạc nền'}
                        className={`inline-block w-full max-w-[110px] truncate px-2 py-1 rounded border font-semibold ${
                          v.music.enabled ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {v.music.enabled ? 'Có' : 'Không'}
                      </span>
                    </td>

                    <td className="px-1 py-1 rounded-r-lg border-y border-r border-white/10 text-center whitespace-nowrap">
                      <span
                        title={v.lut.enabled ? v.lut.label : 'Không có LUT'}
                        className={`inline-block w-full max-w-[110px] truncate px-2 py-1 rounded border font-semibold ${
                          v.lut.enabled ? PRESENT_CELL_CLS : MISSING_CELL_CLS
                        }`}
                      >
                        {v.lut.enabled ? 'Có' : 'Không'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-[#14161B] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-xs font-bold cursor-pointer"
          >
            Đóng &amp; Chỉnh sửa
          </button>
        </div>
      </div>
    </div>
  );
};
