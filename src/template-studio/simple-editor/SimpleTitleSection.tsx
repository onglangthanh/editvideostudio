import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Lock, Type } from 'lucide-react';
import { AspectRatio, TitleAnimationPresetId } from '../../types/studio';
import { DEFAULT_TITLE_TEMPLATE_ACCESS, TitleTemplateAccessConfig } from '../../types/template';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
} from '../templateRepository';
import { evaluateTitleAnimationAccess } from '../../utils/fontAccessControl';
import {
  getAvailableTitleAnimationPresets,
  subscribeCustomTitleAnimations,
} from '../../utils/titleAnimationEngine';
import { TitleAnimationPicker } from '../../components/TitleAnimationPicker';
import { VisualPositionSizeControls } from './VisualPositionSizeControls';

interface SimpleTitleSectionProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  mainTitleText: string;
  secondaryTitleText: string;
  allowSecondaryTitle: boolean;
  allowTextEdit?: boolean;
  allowTransform?: boolean;
  maxTextLength?: number;
  selectedPreset: TitleAnimationPresetId;
  allowedPresets?: TitleAnimationPresetId[];
  aspectRatio?: AspectRatio;
  titlePosition?: { x: number; y: number };
  titleScale?: number;
  isTitleSelectedOnCanvas?: boolean;
  hasActiveTitleClip?: boolean;
  onChangeMainTitle: (val: string) => void;
  onChangeSecondaryTitle: (val: string) => void;
  onChangePreset: (preset: TitleAnimationPresetId) => void;
  onChangeTitlePosition?: (x: number, y: number) => void;
  onChangeTitleScale?: (scale: number) => void;
  onFocusTitleOnCanvas?: () => void;
  onResetTitleTransform?: () => void;
}

export const SimpleTitleSection: React.FC<SimpleTitleSectionProps> = ({
  isOpen,
  onToggleOpen,
  mainTitleText,
  secondaryTitleText,
  allowSecondaryTitle,
  allowTextEdit = true,
  allowTransform = true,
  maxTextLength,
  selectedPreset,
  allowedPresets,
  aspectRatio = '16:9',
  titlePosition = { x: 50, y: 24 },
  titleScale = 1,
  isTitleSelectedOnCanvas = false,
  hasActiveTitleClip = true,
  onChangeMainTitle,
  onChangeSecondaryTitle,
  onChangePreset,
  onChangeTitlePosition,
  onChangeTitleScale,
  onFocusTitleOnCanvas,
  onResetTitleTransform,
}) => {
  const [registryTick, setRegistryTick] = useState(0);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [sessionInfo, setSessionInfo] = useState(() => getStudioSessionInfo());

  useEffect(() => {
    return subscribeCustomTitleAnimations(() => setRegistryTick((v) => v + 1));
  }, []);

  useEffect(() => {
    setSessionInfo(getStudioSessionInfo());
    return subscribeStudioSession((next) => setSessionInfo(next));
  }, []);

  useEffect(() => {
    let active = true;
    repoGetTitleTemplateAccessConfig()
      .then((cfg) => {
        if (active) setAccessConfig(cfg);
      })
      .catch(() => {});
    const unsub = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active) setAccessConfig(cfg);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const presets = useMemo(
    () =>
      getAvailableTitleAnimationPresets(allowedPresets).filter((p) => {
        const perm = evaluateTitleAnimationAccess(p.id, accessConfig, {
          isAdmin: sessionInfo.isAdmin,
          username: sessionInfo.username,
        });
        return perm.allowed;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowedPresets, registryTick, accessConfig, sessionInfo.isAdmin, sessionInfo.username]
  );

  const activePresetInfo = useMemo(
    () => presets.find((p) => p.id === selectedPreset) ?? presets[0],
    [presets, selectedPreset]
  );

  const summaryTitle = mainTitleText.trim() || 'TIÊU ĐỀ MẪU';

  return (
    <div className="rounded-2xl bg-[#273A54] border border-[#4B6688]/70 overflow-hidden transition-colors shadow-sm">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="w-full px-5 py-4 flex flex-col gap-2.5 text-left hover:bg-[#2F4563] transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#1C2541] border border-[#5BC0BE]/35 text-[#5BC0BE] flex items-center justify-center shrink-0">
              <Type className="w-[17px] h-[17px]" />
            </span>
            <div className="min-w-0">
              <span className="block text-[15px] font-display font-bold text-[#F1F5F9] truncate">
                Tiêu đề
              </span>
              <span className="block text-[12.5px] text-[#B8CAE0] truncate">
                {activePresetInfo?.shortLabel || 'Fade In & Out'}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-semibold border transition-colors shrink-0 ${
              isOpen
                ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                : 'bg-[#1C2541] text-[#5BC0BE] border-[#4B6688]'
            }`}
          >
            <span>{isOpen ? 'Thu gọn' : 'Chi tiết'}</span>
            {isOpen ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </span>
        </div>

        {!isOpen && (
          <div className="space-y-2 w-full">
            <div>
              <div className="text-[12px] text-[#B8CAE0]">Nội dung tiêu đề</div>
              <div className="text-[14px] font-display font-bold text-[#F1F5F9] truncate">
                {summaryTitle}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[12px] text-[#B8CAE0]">Hiệu ứng tiêu đề</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {presets.slice(0, 3).map((p) => {
                  const isActive = p.id === selectedPreset;
                  return (
                    <span
                      key={p.id}
                      className={`px-2.5 py-1 rounded-lg text-[12px] font-medium border ${
                        isActive
                          ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE] font-semibold'
                          : 'bg-[#1C2541] text-[#CBD5E1] border-[#3A506B]'
                      }`}
                    >
                      {p.shortLabel}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </button>

      {isOpen && (
        <div className="px-5 pb-5 pt-3 border-t border-[#3A506B] bg-[#1D2D44] space-y-4">
          {allowTextEdit ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[13px] font-semibold text-[#E2E8F0]">
                    Tiêu đề chính
                  </label>
                  {maxTextLength && maxTextLength > 0 && (
                    <span className="text-[11px] font-mono-tabular text-[#9FB3C8]">
                      {mainTitleText.length}/{maxTextLength}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  maxLength={maxTextLength && maxTextLength > 0 ? maxTextLength : 100}
                  value={mainTitleText}
                  onChange={(e) => onChangeMainTitle(e.target.value)}
                  placeholder="Nhập tiêu đề hiển thị trên video..."
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B132B]/80 border border-[#3A506B] text-[14px] font-medium text-[#F1F5F9] placeholder-[#7B92AC] focus:outline-none focus:border-[#5BC0BE]"
                />
              </div>

              {allowSecondaryTitle && (
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-semibold text-[#E2E8F0]">
                    Tiêu đề phụ
                  </label>
                  <input
                    type="text"
                    maxLength={maxTextLength && maxTextLength > 0 ? maxTextLength : 120}
                    value={secondaryTitleText}
                    onChange={(e) => onChangeSecondaryTitle(e.target.value)}
                    placeholder="Nhập dòng mô tả ngắn hoặc khẩu hiệu..."
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B132B]/80 border border-[#3A506B] text-[14px] text-[#F1F5F9] placeholder-[#7B92AC] focus:outline-none focus:border-[#5BC0BE]"
                  />
                </div>
              )}
            </>
          ) : (
            <div className="p-3 rounded-xl bg-[#0B132B]/65 border border-[#3A506B] flex items-center gap-2 text-[12.5px] text-[#5BC0BE]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Nội dung chữ tiêu đề được Admin cố định theo mẫu.</span>
            </div>
          )}

          {hasActiveTitleClip && allowTransform && onChangeTitlePosition && onChangeTitleScale ? (
            <VisualPositionSizeControls
              title="Vị trí & Kích thước tiêu đề"
              x={titlePosition.x}
              y={titlePosition.y}
              scale={titleScale}
              minScale={0.5}
              maxScale={1.9}
              aspectRatio={aspectRatio}
              isCanvasSelected={isTitleSelectedOnCanvas}
              onChangePosition={onChangeTitlePosition}
              onChangeScale={onChangeTitleScale}
              onFocusCanvas={onFocusTitleOnCanvas}
              onReset={onResetTitleTransform}
            />
          ) : !allowTransform ? (
            <div className="p-3 rounded-xl bg-[#0B132B]/65 border border-[#3A506B] flex items-center gap-2 text-[12px] text-[#9FB3C8]">
              <Lock className="w-3.5 h-3.5 shrink-0 text-[#5BC0BE]" />
              <span>Vị trí và kích thước tiêu đề đã được cố định bởi Admin.</span>
            </div>
          ) : null}

          <TitleAnimationPicker
            title="Hiệu ứng tiêu đề"
            theme="navy"
            columns={4}
            pageSize={8}
            value={selectedPreset}
            allowedPresets={allowedPresets}
            previewText={summaryTitle}
            onChangePreset={onChangePreset}
          />
        </div>
      )}
    </div>
  );
};
