import React, { useEffect, useState } from 'react';
import { ArrowLeft, Layers, Sparkles } from 'lucide-react';
import { MotionStudioWorkspace } from '../motion-studio/MotionStudioWorkspace';
import {
  MotionTitlePlacement,
  MotionTitleStudioWorkspace,
} from '../motion-title-studio/MotionTitleStudioWorkspace';
import {
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
} from '../motion-title-studio/types';

export type MotionAssetSubTab = 'title_animation' | 'motion_graphic';

interface MotionAssetsWorkspaceProps {
  defaultAspectRatio?: MotionTitleAspectRatio;
  initialSubTab?: MotionAssetSubTab;
  activeSubTab?: MotionAssetSubTab;
  onChangeSubTab?: (tab: MotionAssetSubTab) => void;
  isAdmin?: boolean;
  visitKey?: number;
  onApplyToTimeline: (
    payload: MotionTitleClipPayload,
    placement: MotionTitlePlacement
  ) => void;
  onExportStandaloneMp4: (payload: MotionTitleClipPayload) => void;
  onOpenAdmin?: () => void;
  onBackToEditor: () => void;
  backLabel?: string;
  onNotify?: (message: string) => void;
}

export const MotionAssetsWorkspace: React.FC<MotionAssetsWorkspaceProps> = ({
  defaultAspectRatio = '16:9',
  initialSubTab = 'title_animation',
  activeSubTab: controlledSubTab,
  onChangeSubTab,
  isAdmin = false,
  visitKey,
  onApplyToTimeline,
  onExportStandaloneMp4,
  onOpenAdmin,
  onBackToEditor,
  backLabel,
  onNotify,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<MotionAssetSubTab>(initialSubTab);

  useEffect(() => {
    if (!controlledSubTab) {
      setInternalSubTab(initialSubTab);
    }
  }, [initialSubTab, controlledSubTab, visitKey]);

  const activeSubTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (tab: MotionAssetSubTab) => {
    if (onChangeSubTab) {
      onChangeSubTab(tab);
    } else {
      setInternalSubTab(tab);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Unified Motion Assets Top Bar with Title Animation / Motion Graphic Switcher */}
      <div className="h-10 px-3 sm:px-4 bg-[#101218] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToEditor}
            className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>{backLabel || 'Quay lại'}</span>
          </button>
          <div className="hidden sm:flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold tracking-tight text-white">
              Motion Assets
            </span>
            <span className="text-[11px] text-zinc-500 truncate">
              · Kho tài nguyên chuyển động cấu trúc gốc
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Phân hệ Motion Assets"
          className="flex items-center gap-1 p-0.5 rounded-lg bg-[#161922] border border-white/[0.08]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'title_animation'}
            onClick={() => setSubTab('title_animation')}
            className={`h-7 px-3 rounded-md text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'title_animation'
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Title Animation</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'motion_graphic'}
            onClick={() => setSubTab('motion_graphic')}
            className={`h-7 px-3 rounded-md text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              activeSubTab === 'motion_graphic'
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Motion Graphic</span>
          </button>
        </div>

        <div className="hidden md:block text-[10.5px] text-zinc-400 whitespace-nowrap">
          {activeSubTab === 'title_animation'
            ? 'Tiêu đề động & Lower-Third'
            : 'Đồ họa nhiều layer & vùng ảnh'}
        </div>
      </div>

      {/* Sub-workspace Body (100% existing creative capabilities preserved) */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeSubTab === 'title_animation' ? (
          <MotionTitleStudioWorkspace
            visitKey={visitKey}
            defaultAspectRatio={defaultAspectRatio}
            onApplyToTimeline={onApplyToTimeline}
            onExportStandaloneMp4={onExportStandaloneMp4}
            onBackToEditor={onBackToEditor}
            backLabel={backLabel}
          />
        ) : (
          <MotionStudioWorkspace
            isAdmin={isAdmin}
            visitKey={visitKey}
            onOpenAdmin={onOpenAdmin}
            onBackToEditor={onBackToEditor}
            backLabel={backLabel}
            onNotify={onNotify}
          />
        )}
      </div>
    </div>
  );
};
