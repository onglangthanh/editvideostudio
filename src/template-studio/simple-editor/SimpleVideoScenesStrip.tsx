import React from 'react';
import { CheckCircle2, Film, Loader2, RefreshCw } from 'lucide-react';
import { MediaAsset } from '../../types/studio';
import { TemplateComponent, TemplateSlotAssignment } from '../../types/template';

interface SimpleVideoScenesStripProps {
  slots: TemplateComponent[];
  assignments: Record<string, TemplateSlotAssignment>;
  uploadedMedia: MediaAsset[];
  playheadTime: number;
  loadingSlotId: string | null;
  onSelectScene: (slot: TemplateComponent) => void;
  onReplaceScene: (slot: TemplateComponent) => void;
}

export const SimpleVideoScenesStrip: React.FC<SimpleVideoScenesStripProps> = ({
  slots,
  assignments,
  uploadedMedia,
  playheadTime,
  loadingSlotId,
  onSelectScene,
  onReplaceScene,
}) => {
  if (slots.length === 0) return null;

  return (
    <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-white/8">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="text-[13px] font-display font-semibold text-[#F5F5F7]">
          Video scenes
        </span>
        <span className="text-[12px] text-[#9CA3AF] font-mono-tabular">
          {slots.length} clips
        </span>
      </div>

      <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 no-scrollbar">
        {slots.map((slot, idx) => {
          const assignment = assignments[slot.id];
          const asset = assignment?.mediaAssetId
            ? uploadedMedia.find((m) => m.id === assignment.mediaAssetId)
            : undefined;
          const isCurrent =
            playheadTime >= slot.startTime - 0.02 &&
            playheadTime < slot.startTime + slot.duration - 0.02;
          const isLoading = loadingSlotId === slot.id;
          const effDur = assignment?.customDuration ?? slot.duration;

          return (
            <div
              key={slot.id}
              onClick={() => onSelectScene(slot)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectScene(slot);
                }
              }}
              aria-label={`Cảnh ${idx + 1}: ${slot.name}`}
              className={`group relative shrink-0 w-[108px] sm:w-[124px] h-[64px] sm:h-[72px] rounded-xl overflow-hidden bg-[#2A2E38] border transition-colors cursor-pointer select-none ${
                isCurrent
                  ? 'border-[#D4A359] ring-1 ring-[#D4A359]/40'
                  : asset
                  ? 'border-white/20 hover:border-white/40'
                  : 'border-white/10 hover:border-white/30'
              }`}
            >
              {asset?.thumbnailUrl ? (
                <img
                  src={asset.thumbnailUrl}
                  alt={asset.name}
                  className="w-full h-full object-cover"
                />
              ) : asset ? (
                <div className="w-full h-full bg-[#1F242D] flex items-center justify-center">
                  <Film className="w-5 h-5 text-[#D4A359]/80" />
                </div>
              ) : null}

              <div
                className={`absolute inset-0 flex flex-col justify-between p-1.5 ${
                  asset?.thumbnailUrl ? 'bg-gradient-to-t from-black/70 via-black/15 to-black/35' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-mono-tabular font-semibold text-white/85">
                    {effDur.toFixed(1)}s
                  </span>
                  {isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 text-[#D4A359] animate-spin" />
                  ) : asset ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : null}
                </div>

                {!asset && (
                  <div className="flex-1 flex items-center justify-center">
                    <span className="text-[13px] font-mono-tabular font-semibold text-white/90">
                      {idx + 1}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-1">
                  {asset ? (
                    <span className="text-[10px] font-mono-tabular font-semibold text-white">
                      {idx + 1}
                    </span>
                  ) : (
                    <span className="text-[10px] text-white/60 truncate">
                      Trống
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReplaceScene(slot);
                    }}
                    title="Thay video cho cảnh này"
                    className="opacity-95 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-black/70 hover:bg-[#D4A359] text-white hover:text-[#0B0C0E] text-[10px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Thay</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
