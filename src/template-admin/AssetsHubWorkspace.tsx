import React from 'react';
import {
  ArrowLeft,
  Image as ImageIcon,
  Music,
  Palette,
  Sparkles,
  Type,
} from 'lucide-react';
import { ColorAdjustments, LutReference, MediaAsset } from '../types/studio';
import {
  BrandAssetFolder,
  BrandAssetItem,
  CubeLutAsset,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_RHYTHM_CONFIG,
  RhythmConfig,
  TemplateComponent,
  TitleTemplateAccessConfig,
} from '../types/template';
import { getAllManagedTitleAnimationPresets } from '../utils/titleAnimationEngine';
import { AdvancedBrandAssetManager } from './AdvancedBrandAssetManager';
import { AudioBeatStudioPanel } from './AudioBeatStudioPanel';
import { ColorLutManagerPanel } from './ColorLutManagerPanel';
import { FontAccessManager } from './FontAccessManager';
import { TitleEffectsManagerPanel } from './TitleEffectsManagerPanel';

export type AssetsHubTab = 'files' | 'fonts' | 'effects' | 'lut' | 'audio';

interface AssetsHubWorkspaceProps {
  activeSubTab: AssetsHubTab;
  onChangeSubTab: (tab: AssetsHubTab) => void;
  onBackToTimeline?: () => void;
  hasActiveTemplate: boolean;
  brandAssets: BrandAssetItem[];
  brandAssetFolders: BrandAssetFolder[];
  luts: CubeLutAsset[];
  globalAdjustments?: ColorAdjustments;
  globalLut?: LutReference;
  accessConfig: TitleTemplateAccessConfig;
  hasSelectedTextComponent: boolean;
  rhythmConfig: RhythmConfig;
  components: TemplateComponent[];
  playheadTime: number;
  totalDuration: number;
  mediaPool: MediaAsset[];
  onChangeRhythm: (next: RhythmConfig) => void;
  onUpdateComponents: (next: TemplateComponent[]) => void;
  onRegisterMediaAsset: (asset: MediaAsset) => void;
  onPersistBrandAudio?: (asset: MediaAsset) => Promise<BrandAssetItem | null>;
  onUpdateAccessConfig: (next: Partial<TitleTemplateAccessConfig>) => Promise<void>;
  onSaveAsset: (asset: BrandAssetItem) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onSaveFolders: (folders: BrandAssetFolder[]) => Promise<void>;
  onInsertAssetToTimeline: (asset: BrandAssetItem) => void;
  onUploadLut: (lut: CubeLutAsset) => Promise<void>;
  onDeleteLut: (lutId: string) => Promise<void>;
  onChangeGlobalColor: (adj: ColorAdjustments, lut?: LutReference) => void;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

export const AssetsHubWorkspace: React.FC<AssetsHubWorkspaceProps> = ({
  activeSubTab,
  onChangeSubTab,
  onBackToTimeline,
  hasActiveTemplate,
  brandAssets,
  brandAssetFolders,
  luts,
  globalAdjustments = DEFAULT_COLOR_ADJUSTMENTS,
  globalLut,
  accessConfig,
  hasSelectedTextComponent,
  rhythmConfig = DEFAULT_RHYTHM_CONFIG,
  components,
  playheadTime,
  totalDuration,
  mediaPool,
  onChangeRhythm,
  onUpdateComponents,
  onRegisterMediaAsset,
  onPersistBrandAudio,
  onUpdateAccessConfig,
  onSaveAsset,
  onDeleteAsset,
  onSaveFolders,
  onInsertAssetToTimeline,
  onUploadLut,
  onDeleteLut,
  onChangeGlobalColor,
  onNotify,
}) => {
  const fontAssetCount = brandAssets.filter((a) => a.mediaType === 'font').length;
  const audioCount =
    brandAssets.filter((a) => a.mediaType === 'audio').length +
    components.filter((c) => c.kind === 'audio').length;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Sub-Navigation Bar inside Kho Assets */}
      <div className="px-3 sm:px-4 py-2 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {onBackToTimeline && (
            <button
              type="button"
              onClick={onBackToTimeline}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Về Timeline</span>
            </button>
          )}

          <div
            role="tablist"
            aria-label="Phân khu trong Kho Assets"
            className="flex items-center p-0.5 rounded-xl bg-[#0B0C0E] border border-white/12 overflow-x-auto no-scrollbar"
          >
            {(
              [
                {
                  id: 'files',
                  label: 'Tài nguyên & Thư mục',
                  count: brandAssets.length,
                  Icon: ImageIcon,
                },
                {
                  id: 'fonts',
                  label: 'Phân quyền Font',
                  count: fontAssetCount,
                  Icon: Type,
                },
                {
                  id: 'effects',
                  label: 'Hiệu ứng chữ',
                  count: getAllManagedTitleAnimationPresets().filter((e) => e.enabled !== false)
                    .length,
                  Icon: Sparkles,
                },
                {
                  id: 'lut',
                  label: 'Màu & LUT',
                  count: luts.length,
                  Icon: Palette,
                },
                {
                  id: 'audio',
                  label: 'Nhạc & Beat',
                  count: audioCount,
                  Icon: Music,
                },
              ] as const
            ).map((item) => {
              const Icon = item.Icon;
              const active = activeSubTab === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => onChangeSubTab(item.id)}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                  <span
                    className={`text-[10.5px] font-mono-tabular ${
                      active ? 'text-[#0B0C0E]/80' : 'text-[#6B7280]'
                    }`}
                  >
                    ({item.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 text-[11px] text-[#9CA3AF] shrink-0">
          <span>Tài nguyên · Font · Hiệu ứng chữ · Màu &amp; LUT · Nhạc</span>
        </div>
      </div>

      {/* Active Sub-Tab Viewport */}
      {activeSubTab === 'files' && (
        <div className="flex-1 min-h-0 flex overflow-hidden bg-[#14161B]">
          <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col">
            <AdvancedBrandAssetManager
              assets={brandAssets}
              folders={brandAssetFolders}
              accessConfig={accessConfig}
              onUpdateAccessConfig={onUpdateAccessConfig}
              hasSelectedTextComponent={hasSelectedTextComponent}
              wideLayout
              onSaveAsset={onSaveAsset}
              onDeleteAsset={onDeleteAsset}
              onSaveFolders={onSaveFolders}
              onInsertAssetToTimeline={onInsertAssetToTimeline}
            />
          </div>
        </div>
      )}

      {activeSubTab === 'fonts' && (
        <FontAccessManager
          brandAssets={brandAssets}
          accessConfig={accessConfig}
          onUpdateAccessConfig={onUpdateAccessConfig}
          onUploadFontAsset={onSaveAsset}
          onNotify={onNotify}
        />
      )}

      {activeSubTab === 'effects' && (
        <TitleEffectsManagerPanel
          accessConfig={accessConfig}
          onUpdateAccessConfig={onUpdateAccessConfig}
          onNotify={onNotify}
        />
      )}

      {activeSubTab === 'lut' && (
        <ColorLutManagerPanel
          luts={luts}
          globalAdjustments={globalAdjustments}
          globalLut={globalLut}
          hasActiveTemplate={hasActiveTemplate}
          accessConfig={accessConfig}
          onUploadLut={onUploadLut}
          onDeleteLut={onDeleteLut}
          onChangeGlobalColor={onChangeGlobalColor}
          onUpdateAccessConfig={onUpdateAccessConfig}
          onNotify={onNotify}
        />
      )}

      {activeSubTab === 'audio' && (
        <div className="flex-1 min-h-0 flex overflow-hidden bg-[#14161B]">
          <div className="w-full max-w-4xl mx-auto flex-1 min-h-0 flex flex-col">
            <AudioBeatStudioPanel
              rhythmConfig={rhythmConfig}
              components={components}
              playheadTime={playheadTime}
              totalDuration={totalDuration}
              mediaPool={mediaPool}
              onChangeRhythm={onChangeRhythm}
              onUpdateComponents={onUpdateComponents}
              onRegisterMediaAsset={onRegisterMediaAsset}
              onPersistBrandAudio={onPersistBrandAudio}
            />
          </div>
        </div>
      )}
    </div>
  );
};
