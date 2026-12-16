import React from 'react';
import { ArrowLeft, Film, ListOrdered, Monitor, Palette, Sparkles } from 'lucide-react';
import {
  BrandAssetItem,
  ExportScreenConfig,
  RhythmProfileItem,
  StartupSplashConfig,
} from '../types/template';
import { AppThemeConfig, DEFAULT_APP_THEME_CONFIG } from '../theme-system/appThemeConfig';
import { AdminTransitionManagerPanel } from '../transitions/AdminTransitionManagerPanel';
import { ExportScreenDesignerPanel } from './ExportScreenDesignerModal';
import { StartupSplashDesignerPanel } from './StartupSplashDesignerPanel';
import { AdminThemesSettingsPanel } from './AdminThemesSettingsPanel';
import { ProfileStudioWorkspace } from '../profile-system/ui/ProfileStudioWorkspace';

export type SettingHubTab = 'splash' | 'export' | 'rhythm' | 'transitions' | 'themes';

interface SettingHubWorkspaceProps {
  activeSubTab: SettingHubTab;
  onChangeSubTab: (tab: SettingHubTab) => void;
  onBackToTimeline?: () => void;
  startupSplashConfig: StartupSplashConfig;
  exportScreenConfig: ExportScreenConfig;
  rhythmProfiles: RhythmProfileItem[];
  brandAssets: BrandAssetItem[];
  appThemeConfig?: AppThemeConfig;
  onSaveStartupSplashConfig: (next: StartupSplashConfig) => Promise<void>;
  onSaveExportScreenConfig: (next: ExportScreenConfig) => Promise<void>;
  onSaveRhythmProfiles: (next: RhythmProfileItem[]) => Promise<void>;
  onSaveBrandAsset: (asset: BrandAssetItem) => Promise<void>;
  onSaveAppThemeConfig?: (next: AppThemeConfig) => Promise<void>;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

export const SettingHubWorkspace: React.FC<SettingHubWorkspaceProps> = ({
  activeSubTab,
  onChangeSubTab,
  onBackToTimeline,
  startupSplashConfig,
  exportScreenConfig,
  rhythmProfiles,
  brandAssets,
  appThemeConfig,
  onSaveStartupSplashConfig,
  onSaveExportScreenConfig,
  onSaveRhythmProfiles,
  onSaveBrandAsset,
  onSaveAppThemeConfig,
  onNotify,
}) => {
  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Sub-Navigation Bar inside Tab Setting */}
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
            aria-label="Phân khu Setting"
            className="flex items-center p-0.5 rounded-xl bg-[#0B0C0E] border border-white/12 overflow-x-auto no-scrollbar"
          >
            {(
              [
                {
                  id: 'splash',
                  label: 'Màn hình Mở đầu',
                  Icon: Monitor,
                },
                {
                  id: 'export',
                  label: 'Màn hình Xuất Video',
                  Icon: Film,
                },
                {
                  id: 'rhythm',
                  label: 'Profile Dựng Video',
                  Icon: ListOrdered,
                },
                {
                  id: 'transitions',
                  label: 'Transition Manager',
                  Icon: Sparkles,
                },
                {
                  id: 'themes',
                  label: 'Themes',
                  Icon: Palette,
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
                </button>
              );
            })}
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 text-[11px] text-[#9CA3AF] shrink-0">
          <span>Màn hình Mở đầu · Xuất Video · Profile Dựng Video · Transition · Themes</span>
        </div>
      </div>

      {activeSubTab === 'splash' ? (
        <StartupSplashDesignerPanel
          config={startupSplashConfig}
          brandAssets={brandAssets}
          embeddedInSetting
          onSaveConfig={onSaveStartupSplashConfig}
          onSaveBrandAsset={onSaveBrandAsset}
          onNotify={onNotify}
        />
      ) : activeSubTab === 'export' ? (
        <ExportScreenDesignerPanel
          initialConfig={exportScreenConfig}
          brandAssets={brandAssets}
          onSaveConfig={onSaveExportScreenConfig}
          onSaveBrandAsset={onSaveBrandAsset}
          onNotify={onNotify}
        />
      ) : activeSubTab === 'transitions' ? (
        <AdminTransitionManagerPanel onNotify={onNotify} />
      ) : activeSubTab === 'themes' ? (
        <AdminThemesSettingsPanel
          savedTheme={appThemeConfig ?? DEFAULT_APP_THEME_CONFIG}
          onSaveTheme={async (next) => {
            if (onSaveAppThemeConfig) {
              await onSaveAppThemeConfig(next);
            }
          }}
          onNotify={onNotify}
        />
      ) : (
        <ProfileStudioWorkspace
          legacyProfiles={rhythmProfiles}
          brandAssets={brandAssets}
          onSaveLegacyProfiles={onSaveRhythmProfiles}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};

