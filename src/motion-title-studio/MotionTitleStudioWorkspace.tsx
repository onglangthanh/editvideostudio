import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  getStudioSessionInfo,
  subscribeStudioSession,
} from '../template-studio/templateRepository';
import { UnifiedMotionWorkbench } from '../unified-motion/editor/UnifiedMotionWorkbench';
import {
  motionTitleToUniversal,
  universalToMotionTitle,
} from '../unified-motion/universalAdapter';
import { MotionTitleAdminDesigner } from './admin/MotionTitleAdminDesigner';
import {
  createBlankMotionTitleTemplate,
  getAllMotionTitleTemplates,
  initializeMotionTitleRepository,
} from './motionTitleRepository';
import {
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
} from './types';

export type MotionTitlePlacement = 'playhead' | 'intro' | 'outro';

interface MotionTitleStudioWorkspaceProps {
  defaultAspectRatio?: MotionTitleAspectRatio;
  onApplyToTimeline: (payload: MotionTitleClipPayload, placement: MotionTitlePlacement) => void;
  onExportStandaloneMp4: (payload: MotionTitleClipPayload) => void;
  onBackToEditor: () => void;
  backLabel?: string;
  visitKey?: number;
}

export const MotionTitleStudioWorkspace: React.FC<MotionTitleStudioWorkspaceProps> = ({
  defaultAspectRatio = '16:9',
  onApplyToTimeline,
  onBackToEditor,
  backLabel,
  visitKey,
}) => {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => getStudioSessionInfo().isAdmin);
  const [isAdminCatalogOpen, setIsAdminCatalogOpen] = useState(false);

  const initialUniversal = useMemo(() => {
    const first =
      getAllMotionTitleTemplates(false)[0] ?? createBlankMotionTitleTemplate('lower_thirds');
    return motionTitleToUniversal(first);
  }, []);

  useEffect(() => {
    void initializeMotionTitleRepository();
    const unsubAuth = subscribeStudioSession((sess) => {
      setIsAdmin(sess.isAdmin);
      if (!sess.isAdmin) {
        setIsAdminCatalogOpen(false);
      }
    });
    return () => unsubAuth();
  }, []);

  return (
    <>
      <UnifiedMotionWorkbench
        domain="motion_title"
        initialTemplate={initialUniversal}
        defaultAspectRatio={defaultAspectRatio}
        isAdmin={isAdmin}
        draftScopeKey="motion_title_unified"
        initialViewMode="gallery"
        visitKey={visitKey}
        onBackToEditor={onBackToEditor}
        backLabel={backLabel}
        onOpenLegacyAdminModal={
          isAdmin ? () => setIsAdminCatalogOpen(true) : undefined
        }
        legacyAdminLabel="Admin Thư viện & Audit"
        onApplyToTimeline={(
          universalTpl,
          userValues,
          userColors,
          userLogos,
          selectedVariantId,
          ratio,
          placement
        ) => {
          const mtSnapshot = universalToMotionTitle(universalTpl);
          const payload: MotionTitleClipPayload = {
            templateId: mtSnapshot.id,
            templateSnapshot: mtSnapshot,
            aspectRatio: ratio,
            customDimensions:
              ratio === 'custom'
                ? universalTpl.canvas.dimensions.custom ??
                  universalTpl.canvas.customDimensions ??
                  mtSnapshot.customCanvasDimensions ?? { width: 1920, height: 600 }
                : undefined,
            userValues,
            userColors,
            userLogos,
            selectedVariantId,
          };
          onApplyToTimeline(payload, placement);
        }}
      />

      {/* Legacy Admin Batch Catalog & Similarity Audit Modal */}
      {isAdmin && isAdminCatalogOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col">
          <div className="h-11 px-4 bg-[#111318] border-b border-white/10 flex items-center justify-between shrink-0">
            <span className="text-xs font-bold text-[#E4B872]">
              Admin Catalog Governance & Similarity Audit
            </span>
            <button
              type="button"
              onClick={() => setIsAdminCatalogOpen(false)}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs text-white flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Đóng
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden bg-[#0B0C0E]">
            <MotionTitleAdminDesigner />
          </div>
        </div>
      )}
    </>
  );
};
