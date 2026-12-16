import React from 'react';
import {
  ChevronLeft,
  FolderKanban,
  Layers,
  MousePointer2,
  Palette,
  Shapes,
  Sliders,
  Sparkles,
  Type,
  Wand2,
} from 'lucide-react';
import { MediaLibraryPanel } from '../../media-library/MediaLibraryPanel';
import {
  BrandKitConfig,
  BrandTitleTemplate,
  ColorAdjustments,
  DuotoneConfig,
  MediaAsset,
  ShapeGraphicConfig,
  TextClip,
  TextPresetId,
  TimelineClip,
  TimelineTrack,
  VideoClip,
} from '../../types/studio';
import { DEFAULT_COLOR_ADJUSTMENTS } from '../../types/template';
import { DUOTONE_PRESETS, createDefaultDuotone } from '../../utils/shapeGenerator';
import { TITLE_ANIMATION_PRESETS } from '../../utils/titleAnimationEngine';
import { LayersDrawer } from './LayersDrawer';
import { ShapesToolsDrawer } from './ShapesToolsDrawer';
import { TextToolsDrawer } from './TextToolsDrawer';

export type EditorToolId =
  | 'select'
  | 'layers'
  | 'text'
  | 'shapes'
  | 'media'
  | 'color'
  | 'effects'
  | 'animation';

export type PropertiesFocusSection = 'default' | 'color' | 'effects' | 'animation';

interface LeftToolPanelProps {
  activeTool: EditorToolId;
  isDrawerOpen: boolean;
  isTablet?: boolean;
  onSelectTool: (tool: EditorToolId) => void;
  onCloseDrawer: () => void;
  // Project / Clips
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  selectedClip: TimelineClip | null;
  selectedClipIds: string[];
  playheadTime: number;
  globalColor?: ColorAdjustments;
  brandKit: BrandKitConfig;
  isTimelineCollapsed?: boolean;
  onToggleTimelineCollapsed?: () => void;
  // Actions
  onUpdateBrandKit: (next: BrandKitConfig) => void;
  onSelectClip: (clipId: string) => void;
  onSeekPlayhead: (time: number) => void;
  onToggleTrackVisible: (trackId: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onDuplicateClip: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onMoveClipOrder?: (clip: TimelineClip, dir: 'up' | 'down') => void;
  onAddMediaAssets: (assets: MediaAsset[]) => void;
  onRemoveMediaAsset: (mediaId: string) => void;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onApplyTemplateClips: (newClips: TimelineClip[], extraMedia?: MediaAsset[]) => void;
  onInsertTextClip: (preset: Partial<TextClip> & { presetId?: TextPresetId }) => void;
  onAddBrandTextPreset: (preset: BrandTitleTemplate) => void;
  onInsertShape: (
    asset: MediaAsset,
    config: ShapeGraphicConfig,
    options?: { label?: string; scale?: number }
  ) => void;
  onUpdateGlobalColor: (next: ColorAdjustments | undefined) => void;
  onAddAdjustmentLayer: () => void;
  onOpenAutoCaptions: () => void;
  onOpenMotionTitleStudio?: () => void;
  onOpenRightProperties: (focus?: PropertiesFocusSection) => void;
  onOpenOverlayInsert?: () => void;
  onOpenOverlayLocalDevice?: () => void;
  onOpenOverlayDrive?: () => void;
  onNotify?: (msg: string) => void;
}

const TOOL_ITEMS: Array<{
  id: EditorToolId;
  label: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'select', label: 'Chọn', title: 'Công cụ Chọn / Di chuyển (V)', icon: MousePointer2 },
  { id: 'layers', label: 'Layers', title: 'Quản lý Lớp & Thứ tự hiển thị', icon: Layers },
  { id: 'text', label: 'Chữ', title: 'Thêm Chữ, Phụ đề & Mẫu Title', icon: Type },
  { id: 'shapes', label: 'Hình', title: 'Hình khối Vector & Brand Kit', icon: Shapes },
  { id: 'media', label: 'Media', title: 'Thư viện Video, Ảnh & Nhạc', icon: FolderKanban },
  { id: 'color', label: 'Màu', title: 'Màu sắc, LUT & Duotone', icon: Palette },
  { id: 'effects', label: 'Hiệu ứng', title: 'Adjustment Layer, Blur & Hiệu ứng', icon: Sparkles },
  { id: 'animation', label: 'Motion', title: 'Hiệu ứng Chuyển động & Motion Title', icon: Wand2 },
];

export const LeftToolPanel: React.FC<LeftToolPanelProps> = ({
  activeTool,
  isDrawerOpen,
  isTablet = false,
  onSelectTool,
  onCloseDrawer,
  tracks,
  clips,
  media,
  selectedClip,
  selectedClipIds,
  playheadTime,
  globalColor,
  brandKit,
  isTimelineCollapsed,
  onToggleTimelineCollapsed,
  onUpdateBrandKit,
  onSelectClip,
  onSeekPlayhead,
  onToggleTrackVisible,
  onUpdateClip,
  onDuplicateClip,
  onDeleteClip,
  onMoveClipOrder,
  onAddMediaAssets,
  onRemoveMediaAsset,
  onAddMediaToTimeline,
  onApplyTemplateClips,
  onInsertTextClip,
  onAddBrandTextPreset,
  onInsertShape,
  onUpdateGlobalColor,
  onAddAdjustmentLayer,
  onOpenAutoCaptions,
  onOpenMotionTitleStudio,
  onOpenRightProperties,
  onOpenOverlayInsert,
  onOpenOverlayLocalDevice,
  onOpenOverlayDrive,
  onNotify,
}) => {
  const selectedTextClip =
    selectedClip?.type === 'text' ? (selectedClip as TextClip) : null;
  const selectedVideoClip =
    selectedClip?.type === 'video' ? (selectedClip as VideoClip) : null;

  const applyDuotoneQuick = (duotone: DuotoneConfig) => {
    if (
      selectedClip &&
      (selectedClip.type === 'video' || selectedClip.type === 'adjustment')
    ) {
      const currentAdj = selectedClip.colorAdjustments ?? DEFAULT_COLOR_ADJUSTMENTS;
      onUpdateClip(
        selectedClip.id,
        {
          colorAdjustments: {
            ...DEFAULT_COLOR_ADJUSTMENTS,
            ...currentAdj,
            duotone,
          },
        } as Partial<TimelineClip>,
        true
      );
      onNotify?.(`Đã áp dụng Duotone cho lớp "${selectedClip.name}"`);
    } else {
      onUpdateGlobalColor({
        ...DEFAULT_COLOR_ADJUSTMENTS,
        ...(globalColor ?? {}),
        duotone,
      });
      onNotify?.('Đã áp dụng Duotone cho màu tổng thể dự án');
    }
    onOpenRightProperties('color');
  };

  const activeDuotone =
    selectedClip &&
    (selectedClip.type === 'video' || selectedClip.type === 'adjustment')
      ? selectedClip.colorAdjustments?.duotone
      : globalColor?.duotone;

  const quickAnimations = TITLE_ANIMATION_PRESETS.slice(0, 6);

  return (
    <div className="flex h-full shrink-0 z-20">
      {/* Slim Photoshop Vertical Tool Rail */}
      <aside
        aria-label="Thanh công cụ bên trái"
        className={`${
          isTablet ? 'w-11' : 'w-[54px]'
        } shrink-0 bg-[#0E1014] border-r border-white/[0.08] flex flex-col items-center py-2 gap-1 overflow-y-auto no-scrollbar`}
      >
        {TOOL_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.id === activeTool && (item.id === 'select' || isDrawerOpen);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTool(item.id)}
              title={item.title}
              aria-label={item.title}
              aria-pressed={isActive}
              className={`w-[42px] py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-[#D4A359]/18 text-[#E8C587] border border-[#D4A359]/55'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/[0.06] border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!isTablet && (
                <span className="text-[9.5px] font-medium leading-none tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              )}
            </button>
          );
        })}
      </aside>

      {/* Collapsible Contextual Drawer (never covers Center Canvas) */}
      {isDrawerOpen && activeTool !== 'select' && (
        <aside
          className={`${
            isTablet ? 'w-[244px]' : 'w-[268px]'
          } shrink-0 bg-[#14161B] border-r border-white/[0.09] flex flex-col min-h-0 overflow-hidden`}
        >
          {/* Micro collapse strip when tool uses a standalone panel like Media */}
          <div className="h-7 px-2.5 bg-[#101217] border-b border-white/[0.06] flex items-center justify-between shrink-0">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              {TOOL_ITEMS.find((t) => t.id === activeTool)?.label}
            </span>
            <button
              type="button"
              onClick={onCloseDrawer}
              title="Thu gọn bảng công cụ bên trái"
              aria-label="Thu gọn bảng công cụ"
              className="w-6 h-5 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {activeTool === 'layers' && (
              <LayersDrawer
                tracks={tracks}
                clips={clips}
                media={media}
                selectedClipIds={selectedClipIds}
                playheadTime={playheadTime}
                isTimelineCollapsed={isTimelineCollapsed}
                onToggleTimelineCollapsed={onToggleTimelineCollapsed}
                onSelectClip={onSelectClip}
                onSeekPlayhead={onSeekPlayhead}
                onToggleTrackVisible={onToggleTrackVisible}
                onToggleClipLock={(clip) =>
                  onUpdateClip(clip.id, { locked: !clip.locked }, true)
                }
                onDuplicateClip={onDuplicateClip}
                onDeleteClip={onDeleteClip}
                onMoveClipOrder={onMoveClipOrder}
                onOpenOverlayInsert={onOpenOverlayInsert}
                onOpenOverlayLocalDevice={onOpenOverlayLocalDevice}
                onOpenOverlayDrive={onOpenOverlayDrive}
              />
            )}

            {activeTool === 'text' && (
              <TextToolsDrawer
                brandKit={brandKit}
                selectedTextClip={selectedTextClip}
                playheadTime={playheadTime}
                onInsertTextClip={onInsertTextClip}
                onUpdateTextClip={(id, patch, rec) =>
                  onUpdateClip(id, patch, rec)
                }
                onAddBrandTextPreset={onAddBrandTextPreset}
                onOpenAutoCaptions={onOpenAutoCaptions}
                onOpenMotionTitleStudio={onOpenMotionTitleStudio}
                onOpenProperties={() => onOpenRightProperties('default')}
                onNotify={onNotify}
              />
            )}

            {activeTool === 'shapes' && (
              <ShapesToolsDrawer
                brandKit={brandKit}
                onUpdateBrandKit={onUpdateBrandKit}
                media={media}
                clips={clips}
                playheadTime={playheadTime}
                onAddMediaAssets={onAddMediaAssets}
                onApplyTemplateClips={onApplyTemplateClips}
                onAddTextPreset={onAddBrandTextPreset}
                onInsertShape={onInsertShape}
                onOpenProperties={() => onOpenRightProperties('default')}
              />
            )}

            {activeTool === 'media' && (
              <MediaLibraryPanel
                media={media}
                onAddMediaAssets={onAddMediaAssets}
                onRemoveMediaAsset={onRemoveMediaAsset}
                onAddToTimeline={onAddMediaToTimeline}
              />
            )}

            {activeTool === 'color' && (
              <div className="h-full overflow-y-auto p-3 space-y-3">
                <div className="rounded-lg bg-[#191C23] border border-white/[0.07] p-2.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#F5F5F7]">
                    Chỉnh màu & Duotone nhanh
                  </div>
                  <p className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
                    {selectedClip &&
                    (selectedClip.type === 'video' ||
                      selectedClip.type === 'adjustment')
                      ? `Đang áp dụng cho lớp: ${selectedClip.name}`
                      : 'Đang áp dụng cho Màu tổng thể (Global Color) toàn dự án.'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Bộ màu Duotone (2 tông)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {DUOTONE_PRESETS.map((preset) => {
                      const isActive =
                        activeDuotone?.enabled &&
                        activeDuotone.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            applyDuotoneQuick(createDefaultDuotone(preset))
                          }
                          className={`rounded-lg border p-2 text-left transition-colors cursor-pointer space-y-1.5 ${
                            isActive
                              ? 'bg-[#D4A359]/15 border-[#D4A359]'
                              : 'bg-[#191C23] hover:bg-[#222630] border-white/[0.08]'
                          }`}
                        >
                          <div
                            className="h-5 w-full rounded"
                            style={{
                              background: `linear-gradient(90deg, ${preset.shadowColor}, ${preset.highlightColor})`,
                            }}
                          />
                          <div className="text-[10.5px] font-medium text-[#E5E7EB] truncate">
                            {preset.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeDuotone?.enabled && (
                  <button
                    type="button"
                    onClick={() =>
                      applyDuotoneQuick({ ...activeDuotone, enabled: false })
                    }
                    className="w-full h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-[#E5E7EB] cursor-pointer"
                  >
                    Tắt Duotone đang bật
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenRightProperties('color')}
                  className="w-full h-8 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Mở thanh chỉnh Màu & LUT</span>
                </button>
              </div>
            )}

            {activeTool === 'effects' && (
              <div className="h-full overflow-y-auto p-3 space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    onAddAdjustmentLayer();
                    onOpenRightProperties('effects');
                  }}
                  className="w-full h-9 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>+ Thêm Adjustment Layer</span>
                </button>

                <div className="rounded-lg bg-[#191C23] border border-white/[0.07] p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-[#F5F5F7]">
                    Hiệu ứng nhanh cho Video chọn
                  </div>
                  {selectedVideoClip && !selectedVideoClip.locked ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'none', label: 'Không' },
                          { id: 'zoom_in', label: 'Zoom In' },
                          { id: 'zoom_out', label: 'Zoom Out' },
                          { id: 'pan_left', label: 'Pan Trái' },
                          { id: 'pan_right', label: 'Pan Phải' },
                          { id: 'vignette', label: 'Tối góc' },
                        ] as const
                      ).map((eff) => {
                        const active =
                          (selectedVideoClip.effectConfig?.preset ??
                            selectedVideoClip.effectPreset ??
                            'none') === eff.id;
                        return (
                          <button
                            key={eff.id}
                            type="button"
                            onClick={() => {
                              onUpdateClip(
                                selectedVideoClip.id,
                                {
                                  effectPreset: eff.id,
                                  effectConfig:
                                    eff.id === 'none'
                                      ? undefined
                                      : { preset: eff.id, intensity: 0.65, speed: 1 },
                                },
                                true
                              );
                              onOpenRightProperties('effects');
                            }}
                            className={`h-7 px-2 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#111317] hover:bg-[#1E222B] border-white/[0.08] text-[#D1D5DB]'
                            }`}
                          >
                            {eff.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[10.5px] text-[#9CA3AF]">
                      Chọn 1 Video clip hoặc thêm Adjustment Layer để chỉnh Blur, 3D LUT và Duotone bên phải.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenRightProperties('effects')}
                  className="w-full h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#F5F5F7] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Mở chi tiết Hiệu ứng bên phải</span>
                </button>
              </div>
            )}

            {activeTool === 'animation' && (
              <div className="h-full overflow-y-auto p-3 space-y-3">
                {onOpenMotionTitleStudio && (
                  <button
                    type="button"
                    onClick={onOpenMotionTitleStudio}
                    className="w-full h-9 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Mở Motion Title Studio</span>
                  </button>
                )}

                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Chuyển động Chữ nhanh
                  </div>
                  {selectedTextClip && !selectedTextClip.locked ? (
                    <div className="space-y-1">
                      {quickAnimations.map((preset) => {
                        const isActive =
                          selectedTextClip.titleAnimation?.preset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              onUpdateClip(
                                selectedTextClip.id,
                                { titleAnimation: { ...preset.defaultConfig } },
                                true
                              );
                              onOpenRightProperties('animation');
                            }}
                            className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#191C23] hover:bg-[#222630] border-white/[0.08] text-[#E5E7EB]'
                            }`}
                          >
                            <div className="text-[11px] font-semibold">
                              {preset.label}
                            </div>
                            <div className="text-[10px] text-[#9CA3AF] truncate">
                              {preset.description}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
                      Chọn một lớp Chữ trên Canvas hoặc Timeline để gắn hiệu ứng chuyển động vào/ra, hoặc mở Bảng Thuộc tính bên phải.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenRightProperties('animation')}
                  className="w-full h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#F5F5F7] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Mở Animation bên phải</span>
                </button>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
