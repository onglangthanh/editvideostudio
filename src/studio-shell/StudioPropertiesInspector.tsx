import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Gauge,
  Lock,
  Sliders,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TitleAnimationPicker } from '../components/TitleAnimationPicker';
import { ColorAndDuotoneEditor } from '../components/editor-tools/ColorAndDuotoneEditor';
import { MotionTitleUserEditor } from '../motion-title-studio/components/MotionTitleUserEditor';
import { VisualFontPicker } from '../template-admin/VisualFontPicker';
import {
  MediaAsset,
  OverlayBlendMode,
  TextClip,
  TimelineClip,
  TitleAnimationConfig,
  TitleAnimationPresetId,
} from '../types/studio';
import { CubeLutAsset } from '../types/template';
import { roundTime } from '../utils/timecode';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { getClipCategoryLabel } from './clipBuilderHelpers';

interface StudioPropertiesInspectorProps {
  selectedClip: TimelineClip | null;
  media: MediaAsset[];
  totalDuration: number;
  luts?: CubeLutAsset[];
  isAdmin?: boolean;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onDuplicateClip?: (clipId: string) => void;
  onDeleteClip?: (clipId: string) => void;
  onSeekToClip?: (clip: TimelineClip) => void;
  onSaveClipAsTemplate?: (clip: TimelineClip) => void;
  /** Shown when no clip is selected (or via quick toggle) */
  defaultConfigPanel?: React.ReactNode;
  defaultConfigTitle?: string;
}

const BLEND_MODES: Array<{ value: OverlayBlendMode; label: string }> = [
  { value: 'source-over', label: 'Mặc định (Alpha)' },
  { value: 'screen', label: 'Screen (Lọc nền đen)' },
  { value: 'lighten', label: 'Lighten (Sáng nhẹ)' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'soft-light', label: 'Soft Light' },
  { value: 'multiply', label: 'Multiply (Khử trắng)' },
];

const CollapsibleSection: React.FC<{
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-white/[0.06]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full h-8 px-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.05em] text-[#9CA3AF] hover:text-white hover:bg-white/[0.03] cursor-pointer"
      >
        <span>{title}</span>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && <div className="px-3 pb-3 pt-1 space-y-2.5">{children}</div>}
    </section>
  );
};

export const StudioPropertiesInspector: React.FC<StudioPropertiesInspectorProps> = ({
  selectedClip,
  media,
  totalDuration,
  luts = [],
  isAdmin = false,
  onUpdateClip,
  onDuplicateClip,
  onDeleteClip,
  onSeekToClip,
  onSaveClipAsTemplate,
  defaultConfigPanel,
  defaultConfigTitle = 'Cấu hình dự án & Nhịp',
}) => {
  const [modeOverride, setModeOverride] = useState<'selection' | 'config'>('selection');
  const [ltLineIdx, setLtLineIdx] = useState(0);

  useEffect(() => {
    setModeOverride('selection');
    setLtLineIdx(0);
  }, [selectedClip?.id]);

  const showSelection = Boolean(selectedClip && modeOverride === 'selection');

  if (!showSelection) {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[#101218] overflow-hidden">
        {selectedClip && (
          <div className="px-2.5 py-1.5 border-b border-white/[0.06] bg-[#14171F] flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] text-[#9CA3AF] truncate">{defaultConfigTitle}</span>
            <button
              type="button"
              onClick={() => setModeOverride('selection')}
              className="h-6 px-2 rounded bg-[#D4A359]/18 text-[#E4B872] text-[10.5px] font-medium cursor-pointer whitespace-nowrap"
            >
              Sửa đối tượng đang chọn
            </button>
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-y-auto">
          {defaultConfigPanel || (
            <div className="p-6 text-center space-y-2 text-xs text-[#9CA3AF]">
              <Sliders className="w-6 h-6 text-[#D4A359]/60 mx-auto" />
              <div className="font-medium text-white">Chưa chọn đối tượng</div>
              <p className="text-[11px]">
                Nhấn vào một lớp trên Canvas hoặc Timeline để chỉnh thuộc tính chi tiết.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const clip = selectedClip!;
  const videoAssets = media.filter((m) => m.type === 'video');

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#101218] text-xs overflow-hidden">
      {/* Contextual Object Header */}
      <div className="px-3 py-2 border-b border-white/[0.08] bg-[#14171F] space-y-1.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#E4B872]">
              {getClipCategoryLabel(clip)}
            </div>
            <div className="text-xs font-semibold text-white truncate">{clip.name}</div>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {onSeekToClip && (
              <button
                type="button"
                onClick={() => onSeekToClip(clip)}
                title="Đưa Playhead tới đầu đối tượng này"
                className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onUpdateClip(clip.id, { locked: !clip.locked }, true)}
              title={clip.locked ? 'Mở khóa' : 'Khóa vị trí'}
              className={`w-6 h-6 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer ${
                clip.locked ? 'text-[#E4B872]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {clip.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
            {onDuplicateClip && (
              <button
                type="button"
                onClick={() => onDuplicateClip(clip.id)}
                title="Nhân đôi"
                className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}
            {onDeleteClip && (
              <button
                type="button"
                onClick={() => onDeleteClip(clip.id)}
                title="Xóa khỏi dự án"
                className="w-6 h-6 rounded hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-400 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          {defaultConfigPanel && (
            <button
              type="button"
              onClick={() => setModeOverride('config')}
              className="text-[10.5px] text-[#9CA3AF] hover:text-[#E4B872] cursor-pointer"
            >
              ← Quay về {defaultConfigTitle}
            </button>
          )}
          {isAdmin &&
            onSaveClipAsTemplate &&
            clip.type === 'text' && (
              <button
                type="button"
                onClick={() => onSaveClipAsTemplate(clip)}
                title="Lưu phiên bản này thành mẫu dùng chung trong thư viện gốc (Admin)"
                className="h-6 px-2 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[10.5px] font-medium text-[#E4B872] inline-flex items-center gap-1 cursor-pointer ml-auto"
              >
                <BookmarkPlus className="w-3 h-3" />
                <span>Lưu thành mẫu</span>
              </button>
            )}
        </div>
      </div>

      {/* Contextual Property Groups */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Shared Timing Group */}
        <CollapsibleSection title="Thời gian hiển thị" defaultOpen>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Bắt đầu (s)</span>
              <input
                type="number"
                min={0}
                max={Math.max(600, totalDuration)}
                step={0.1}
                disabled={clip.locked}
                value={Number(clip.startTime.toFixed(2))}
                onChange={(e) =>
                  onUpdateClip(
                    clip.id,
                    { startTime: roundTime(Math.max(0, Number(e.target.value) || 0)) },
                    true
                  )
                }
                className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Thời lượng (s)</span>
              <input
                type="number"
                min={0.3}
                max={600}
                step={0.1}
                disabled={clip.locked}
                value={Number(clip.duration.toFixed(2))}
                onChange={(e) => {
                  const dur = roundTime(Math.max(0.3, Number(e.target.value) || 0.5));
                  onUpdateClip(
                    clip.id,
                    { duration: dur, outPoint: roundTime((clip.inPoint || 0) + dur) },
                    true
                  );
                }}
                className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
              />
            </label>
          </div>
        </CollapsibleSection>

        {/* MOTION TITLE */}
        {clip.type === 'text' && clip.motionTitle && (
          <CollapsibleSection title="Nội dung & Biến thể Motion" defaultOpen>
            <MotionTitleUserEditor
              payload={clip.motionTitle}
              hideAspectSelector
              compact
              onChange={(nextPayload) => {
                const textSummary =
                  Object.values(nextPayload.userValues).filter(Boolean).slice(0, 2).join('\n') ||
                  clip.name;
                onUpdateClip(
                  clip.id,
                  { motionTitle: nextPayload, text: textSummary } as Partial<TextClip>,
                  true
                );
              }}
            />
          </CollapsibleSection>
        )}

        {/* CLASSIC TITLE / LOWER-THIRD */}
        {clip.type === 'text' && !clip.motionTitle && (
          <>
            <CollapsibleSection title="Nội dung Title" defaultOpen>
              {clip.lowerThird ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1 flex-wrap">
                    {clip.lowerThird.lines.map((ln, idx) => (
                      <button
                        key={ln.id || idx}
                        type="button"
                        onClick={() => setLtLineIdx(idx)}
                        className={`h-6 px-2 rounded text-[10.5px] font-medium cursor-pointer ${
                          ltLineIdx === idx
                            ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                            : 'bg-[#0B0C0E] border border-white/[0.08] text-[#D1D5DB]'
                        }`}
                      >
                        Dòng {idx + 1}
                      </button>
                    ))}
                  </div>
                  {clip.lowerThird.lines[ltLineIdx] && (() => {
                    const line = clip.lowerThird.lines[ltLineIdx];
                    const updateLine = (patch: Partial<typeof line>) => {
                      const nextLines = clip.lowerThird!.lines.map((l, i) =>
                        i === ltLineIdx ? { ...l, ...patch } : l
                      );
                      onUpdateClip(
                        clip.id,
                        {
                          lowerThird: { ...clip.lowerThird!, lines: nextLines },
                          text: nextLines.map((l) => l.text).join('\n'),
                        },
                        true
                      );
                    };
                    return (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={line.text}
                          onChange={(e) => updateLine({ text: e.target.value })}
                          className="w-full h-8 px-2.5 rounded bg-[#0B0C0E] border border-white/[0.12] text-xs text-white"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-1">
                            <span className="text-[10.5px] text-[#9CA3AF]">Cỡ chữ</span>
                            <input
                              type="number"
                              min={12}
                              max={140}
                              value={line.fontSize}
                              onChange={(e) =>
                                updateLine({ fontSize: Math.max(12, Number(e.target.value) || 24) })
                              }
                              className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10.5px] text-[#9CA3AF]">Màu chữ</span>
                            <input
                              type="color"
                              value={line.color || '#ffffff'}
                              onChange={(e) => updateLine({ color: e.target.value })}
                              className="w-full h-7 rounded bg-[#0B0C0E] border border-white/[0.1] cursor-pointer"
                            />
                          </label>
                        </div>
                        <VisualFontPicker
                          value={line.fontFamily}
                          onChange={(fontFamily) => updateLine({ fontFamily })}
                        />
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    value={clip.text}
                    onChange={(e) => onUpdateClip(clip.id, { text: e.target.value }, true)}
                    className="w-full px-2.5 py-1.5 rounded bg-[#0B0C0E] border border-white/[0.12] text-xs text-white resize-y"
                  />
                  <VisualFontPicker
                    value={clip.fontFamily}
                    onChange={(fontFamily) => onUpdateClip(clip.id, { fontFamily }, true)}
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">Cỡ chữ</span>
                      <input
                        type="number"
                        min={12}
                        max={160}
                        value={clip.fontSize}
                        onChange={(e) =>
                          onUpdateClip(
                            clip.id,
                            { fontSize: Math.max(12, Number(e.target.value) || 32) },
                            true
                          )
                        }
                        className="w-full h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">Màu chữ</span>
                      <input
                        type="color"
                        value={clip.color || '#ffffff'}
                        onChange={(e) => onUpdateClip(clip.id, { color: e.target.value }, true)}
                        className="w-full h-7 rounded bg-[#0B0C0E] border border-white/[0.1] cursor-pointer"
                      />
                    </label>
                    <div className="space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">Căn lề</span>
                      <div className="grid grid-cols-3 gap-0.5 h-7">
                        {(
                          [
                            { id: 'left', icon: AlignLeft },
                            { id: 'center', icon: AlignCenter },
                            { id: 'right', icon: AlignRight },
                          ] as const
                        ).map((a) => {
                          const Icon = a.icon;
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => onUpdateClip(clip.id, { textAlign: a.id }, true)}
                              className={`rounded flex items-center justify-center cursor-pointer ${
                                clip.textAlign === a.id
                                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                                  : 'bg-[#0B0C0E] border border-white/[0.08] text-[#9CA3AF]'
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </CollapsibleSection>

            <CollapsibleSection title="Vị trí & Kích thước" defaultOpen>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="space-y-1">
                  <span className="text-[10px] text-[#9CA3AF]">X (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(clip.x)}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { x: Number(e.target.value) || 50 }, true)
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[#9CA3AF]">Y (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(clip.y)}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { y: Number(e.target.value) || 50 }, true)
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[#9CA3AF]">Rộng (%)</span>
                  <input
                    type="number"
                    min={20}
                    max={100}
                    value={Math.round(clip.maxWidthPercent ?? 82)}
                    onChange={(e) =>
                      onUpdateClip(
                        clip.id,
                        { maxWidthPercent: Math.max(20, Math.min(100, Number(e.target.value) || 82)) },
                        true
                      )
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#9CA3AF]">Độ mờ (Opacity)</span>
                  <span className="font-mono-tabular text-[#E4B872]">
                    {Math.round((clip.opacity ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={clip.opacity ?? 1}
                  onChange={(e) =>
                    onUpdateClip(clip.id, { opacity: Number(e.target.value) }, true)
                  }
                  className="w-full accent-[#D4A359]"
                />
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Hiệu ứng chuyển động" defaultOpen={false}>
              <TitleAnimationPicker
                value={(clip.titleAnimation?.preset ?? 'none') as TitleAnimationPresetId}
                animationConfig={clip.titleAnimation}
                previewText={clip.text}
                showTimingControls
                columns={2}
                onChangePreset={(preset: TitleAnimationPresetId) =>
                  onUpdateClip(
                    clip.id,
                    {
                      titleAnimation:
                        preset === 'none'
                          ? undefined
                          : getTitleAnimationPresetConfig(preset),
                    },
                    true
                  )
                }
                onChangeTiming={(patch: Partial<TitleAnimationConfig>) =>
                  onUpdateClip(
                    clip.id,
                    {
                      titleAnimation: {
                        ...(clip.titleAnimation ?? getTitleAnimationPresetConfig('fade')),
                        ...patch,
                      },
                    },
                    true
                  )
                }
              />
            </CollapsibleSection>
          </>
        )}

        {/* OVERLAY / MOV / LOGO / SHAPE */}
        {clip.type === 'overlay' && (
          <>
            <CollapsibleSection title="Vị trí & Kích thước" defaultOpen>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[#9CA3AF]">Vị trí X (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(clip.x)}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { x: Number(e.target.value) || 50 }, true)
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[#9CA3AF]">Vị trí Y (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(clip.y)}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { y: Number(e.target.value) || 50 }, true)
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#9CA3AF]">Tỷ lệ (Scale)</span>
                  <span className="font-mono-tabular text-[#E4B872]">
                    {Math.round(clip.scale ?? 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={250}
                  step={2}
                  value={clip.scale ?? 100}
                  onChange={(e) =>
                    onUpdateClip(clip.id, { scale: Number(e.target.value) }, true)
                  }
                  className="w-full accent-[#D4A359]"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#9CA3AF]">Xoay (Rotation)</span>
                  <span className="font-mono-tabular text-[#E4B872]">
                    {Math.round(clip.rotation ?? 0)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={clip.rotation ?? 0}
                  onChange={(e) =>
                    onUpdateClip(clip.id, { rotation: Number(e.target.value) }, true)
                  }
                  className="w-full accent-[#D4A359]"
                />
              </div>
            </CollapsibleSection>

            <CollapsibleSection title="Hòa trộn & Fade" defaultOpen>
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#9CA3AF]">Độ mờ (Opacity)</span>
                  <span className="font-mono-tabular text-[#E4B872]">
                    {Math.round((clip.opacity ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={clip.opacity ?? 1}
                  onChange={(e) =>
                    onUpdateClip(clip.id, { opacity: Number(e.target.value) }, true)
                  }
                  className="w-full accent-[#D4A359]"
                />
              </div>
              <label className="space-y-1 block">
                <span className="text-[10.5px] text-[#9CA3AF]">Chế độ hòa trộn</span>
                <select
                  value={clip.blendMode || 'source-over'}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      { blendMode: e.target.value as OverlayBlendMode },
                      true
                    )
                  }
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                >
                  {BLEND_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-[#9CA3AF]">Fade In (s)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    value={Number((clip.fadeIn ?? 0).toFixed(1))}
                    onChange={(e) =>
                      onUpdateClip(
                        clip.id,
                        { fadeIn: Math.max(0, Number(e.target.value) || 0) },
                        true
                      )
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[#9CA3AF]">Fade Out (s)</span>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    step={0.1}
                    value={Number((clip.fadeOut ?? 0).toFixed(1))}
                    onChange={(e) =>
                      onUpdateClip(
                        clip.id,
                        { fadeOut: Math.max(0, Number(e.target.value) || 0) },
                        true
                      )
                    }
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                  />
                </label>
              </div>
            </CollapsibleSection>
          </>
        )}

        {/* VIDEO CLIP */}
        {clip.type === 'video' && (
          <>
            <CollapsibleSection title="Nguồn & Tốc độ Video" defaultOpen>
              {videoAssets.length > 0 && (
                <label className="space-y-1 block">
                  <span className="text-[10.5px] text-[#9CA3AF]">Tệp video nguồn</span>
                  <select
                    value={clip.mediaId}
                    onChange={(e) => {
                      const nextAsset = videoAssets.find((v) => v.id === e.target.value);
                      if (!nextAsset) return;
                      onUpdateClip(
                        clip.id,
                        { mediaId: nextAsset.id, name: nextAsset.name },
                        true
                      );
                    }}
                    className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  >
                    {videoAssets.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.duration.toFixed(1)}s)
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-[#9CA3AF] inline-flex items-center gap-1">
                    <Gauge className="w-3 h-3 text-[#E4B872]" />
                    Tốc độ
                  </span>
                  <span className="font-mono-tabular text-[#E4B872]">
                    {(clip.speed ?? 1).toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={clip.speed ?? 1}
                  onChange={(e) =>
                    onUpdateClip(clip.id, { speed: Number(e.target.value) }, true)
                  }
                  className="w-full accent-[#D4A359]"
                />
              </div>

              <button
                type="button"
                onClick={() =>
                  onUpdateClip(clip.id, { muted: !clip.muted }, true)
                }
                className={`w-full h-7 px-2.5 rounded border text-[11px] font-medium inline-flex items-center justify-between cursor-pointer ${
                  clip.muted
                    ? 'bg-[#0B0C0E] border-white/[0.1] text-[#9CA3AF]'
                    : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {clip.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  Âm thanh gốc video
                </span>
                <span>{clip.muted ? 'Đang tắt' : 'Đang bật'}</span>
              </button>
            </CollapsibleSection>

            <CollapsibleSection title="Khung hình & Màu sắc" defaultOpen={false}>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateClip(clip.id, { fit: 'cover' }, true)}
                  className={`h-7 rounded border text-[11px] cursor-pointer ${
                    clip.fit !== 'contain'
                      ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB]'
                  }`}
                >
                  Lấp đầy (Cover)
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateClip(clip.id, { fit: 'contain' }, true)}
                  className={`h-7 rounded border text-[11px] cursor-pointer ${
                    clip.fit === 'contain'
                      ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB]'
                  }`}
                >
                  Vừa khung (Contain)
                </button>
              </div>
              <ColorAndDuotoneEditor
                title="Màu & Duotone cảnh này"
                colorAdjustments={clip.colorAdjustments}
                onChange={(colorAdjustments, rec) =>
                  onUpdateClip(clip.id, { colorAdjustments }, rec)
                }
              />
            </CollapsibleSection>
          </>
        )}

        {/* AUDIO CLIP */}
        {clip.type === 'audio' && (
          <CollapsibleSection title="Âm lượng & Fade nhạc" defaultOpen>
            <div className="space-y-1">
              <div className="flex justify-between text-[10.5px]">
                <span className="text-[#9CA3AF]">Âm lượng</span>
                <span className="font-mono-tabular text-[#E4B872]">
                  {Math.round((clip.volume ?? 0.8) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={clip.volume ?? 0.8}
                onChange={(e) =>
                  onUpdateClip(clip.id, { volume: Number(e.target.value) }, true)
                }
                className="w-full accent-[#D4A359]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Fade In (s)</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.1}
                  value={Number((clip.fadeIn ?? 0.3).toFixed(1))}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      { fadeIn: Math.max(0, Number(e.target.value) || 0) },
                      true
                    )
                  }
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Fade Out (s)</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.1}
                  value={Number((clip.fadeOut ?? 0.6).toFixed(1))}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      { fadeOut: Math.max(0, Number(e.target.value) || 0) },
                      true
                    )
                  }
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
              </label>
            </div>

            <label className="flex items-center justify-between text-[11px] text-[#D1D5DB] cursor-pointer pt-1">
              <span>Tự động lặp lại nếu thiếu độ dài</span>
              <input
                type="checkbox"
                checked={Boolean(clip.loop)}
                onChange={(e) => onUpdateClip(clip.id, { loop: e.target.checked }, true)}
                className="accent-[#D4A359]"
              />
            </label>
          </CollapsibleSection>
        )}

        {/* ADJUSTMENT / LUT CLIP */}
        {clip.type === 'adjustment' && (
          <CollapsibleSection title="LUT màu & Chỉnh màu" defaultOpen>
            {luts.length > 0 && (
              <label className="space-y-1 block">
                <span className="text-[10.5px] text-[#9CA3AF]">LUT đang áp dụng</span>
                <select
                  value={clip.lut?.lutId || ''}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      {
                        lut: {
                          lutId: e.target.value,
                          enabled: Boolean(e.target.value),
                          intensity: clip.lut?.intensity ?? 0.75,
                        },
                      },
                      true
                    )
                  }
                  className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                >
                  <option value="">-- Không dùng LUT --</option>
                  {luts.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {clip.lut?.enabled && (
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px]">
                  <span className="text-[#9CA3AF]">Cường độ LUT</span>
                  <span className="font-mono-tabular text-[#E4B872]">
                    {Math.round((clip.lut.intensity ?? 0.75) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={clip.lut.intensity ?? 0.75}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      {
                        lut: { ...clip.lut!, intensity: Number(e.target.value) },
                      },
                      true
                    )
                  }
                  className="w-full accent-[#D4A359]"
                />
              </div>
            )}
            <ColorAndDuotoneEditor
              title="Tinh chỉnh nhanh"
              colorAdjustments={clip.colorAdjustments}
              onChange={(colorAdjustments, rec) =>
                onUpdateClip(clip.id, { colorAdjustments }, rec)
              }
            />
          </CollapsibleSection>
        )}
      </div>
    </div>
  );
};
