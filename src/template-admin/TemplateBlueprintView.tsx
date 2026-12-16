import React from 'react';
import {
  ChevronRight,
  Clock,
  EyeOff,
  Film,
  Image as ImageIcon,
  Layers,
  Lock,
  Music,
  Play,
  Sliders,
  Sparkles,
  Type,
} from 'lucide-react';
import {
  ClipPermissionLevel,
  TemplateComponent,
  TemplateComponentKind,
  resolveComponentPermission,
} from '../types/template';
import { formatTimecode } from '../utils/timecode';
import { TemplateLockQuickMenu } from './TemplateLockQuickMenu';

interface TemplateBlueprintViewProps {
  components: TemplateComponent[];
  selectedId: string | null;
  playheadTime: number;
  onSelectAndInspect: (compId: string, startTime: number) => void;
  onQuickChangePermission?: (compId: string, nextPerm: ClipPermissionLevel) => void;
}

const KIND_META: Record<
  TemplateComponentKind,
  { label: string; icon: React.ComponentType<{ className?: string }>; iconColor: string }
> = {
  intro: { label: 'Intro', icon: Play, iconColor: 'text-[#D4A359]' },
  outro: { label: 'Outro', icon: Play, iconColor: 'text-[#D4A359]' },
  video_slot: { label: 'Video Slot', icon: Film, iconColor: 'text-emerald-300' },
  image_slot: { label: 'Ảnh Slot', icon: ImageIcon, iconColor: 'text-emerald-300' },
  text: { label: 'Chữ / Tiêu đề', icon: Type, iconColor: 'text-sky-300' },
  overlay: { label: 'Logo / Overlay', icon: Layers, iconColor: 'text-amber-300' },
  audio: { label: 'Âm thanh / Nhạc', icon: Music, iconColor: 'text-emerald-300' },
  effect: { label: 'Adjustment Layer (Blur / LUT)', icon: Sparkles, iconColor: 'text-violet-300' },
};

const PERMISSION_META: Record<
  ClipPermissionLevel,
  { label: string; colorClass: string }
> = {
  locked: { label: 'Khóa cứng', colorClass: 'text-amber-300' },
  replaceable: { label: 'Cho thay thế', colorClass: 'text-emerald-300' },
  editable: { label: 'Cho chỉnh sửa', colorClass: 'text-sky-300' },
  optional: { label: 'Tùy chọn bật/tắt', colorClass: 'text-violet-300' },
  admin_only: { label: 'Chỉ Admin', colorClass: 'text-rose-300' },
};

export const TemplateBlueprintView: React.FC<TemplateBlueprintViewProps> = ({
  components,
  selectedId,
  playheadTime,
  onSelectAndInspect,
  onQuickChangePermission,
}) => {
  const sorted = [...components].sort(
    (a, b) => a.startTime - b.startTime || a.layerOrder - b.layerOrder
  );

  if (sorted.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-xs text-[#9CA3AF]">
        Chưa có thành phần nào trong cấu trúc Template. Bấm các nút + phía trên để thêm layer.
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-2.5 sm:p-3 space-y-2 bg-[#0B0C0E]">
      {sorted.map((comp, idx) => {
        const meta = KIND_META[comp.kind] ?? KIND_META.video_slot;
        const Icon = meta.icon;
        const perm = resolveComponentPermission(comp);
        const permMeta = PERMISSION_META[perm];
        const isSelected = selectedId === comp.id;
        const isUnderPlayhead =
          playheadTime >= comp.startTime && playheadTime <= comp.startTime + comp.duration;
        const endTime = comp.startTime + comp.duration;

        return (
          <div
            key={comp.id}
            onClick={() => onSelectAndInspect(comp.id, comp.startTime)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectAndInspect(comp.id, comp.startTime);
              }
            }}
            className={`w-full text-left rounded-xl border p-2.5 sm:p-3 flex items-center gap-2.5 transition-colors cursor-pointer ${
              isSelected
                ? 'bg-[#1D1B16] border-[#D4A359]'
                : isUnderPlayhead
                ? 'bg-[#161920] border-white/25'
                : 'bg-[#14161B] border-white/10 hover:border-white/20'
            }`}
          >
            {/* Compact Index + Kind Icon */}
            <div className="w-10 h-10 rounded-lg bg-[#0B0C0E] border border-white/10 flex flex-col items-center justify-center shrink-0">
              <Icon className={`w-4 h-4 ${meta.iconColor}`} />
              <span className="text-[9px] font-mono-tabular text-[#9CA3AF] mt-0.5">
                #{idx + 1}
              </span>
            </div>

            {/* Info Column (Zero pill clutter) */}
            <div className="flex-1 min-w-0 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F5F5F7] truncate">
                  {comp.name}
                </span>
                <span className="text-[11px] font-mono-tabular text-[#D4A359] shrink-0">
                  {comp.duration.toFixed(1)}s
                </span>
              </div>

              <div className="text-[11px] text-[#9CA3AF] font-mono-tabular flex flex-wrap items-center gap-x-1.5">
                <span>{meta.label}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {formatTimecode(comp.startTime, false)} → {formatTimecode(endTime, false)}
                </span>
                <span>·</span>
                <span className={`font-sans font-medium inline-flex items-center gap-1 ${permMeta.colorClass}`}>
                  {perm === 'locked' && <Lock className="w-3 h-3" />}
                  {perm === 'admin_only' && <EyeOff className="w-3 h-3" />}
                  {permMeta.label}
                </span>
              </div>
            </div>

            {/* Quick Lock / Unlock Icon Menu & Inspect CTA */}
            <div className="flex items-center gap-1.5 shrink-0">
              {onQuickChangePermission && (
                <TemplateLockQuickMenu
                  component={comp}
                  onChangePermission={onQuickChangePermission}
                />
              )}

              <span className="min-w-[36px] min-h-[36px] rounded-lg bg-[#1B1E25] border border-white/10 text-[#D4A359] flex items-center justify-center">
                <Sliders className="w-3.5 h-3.5 sm:hidden" />
                <ChevronRight className="w-4 h-4 hidden sm:block" />
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
