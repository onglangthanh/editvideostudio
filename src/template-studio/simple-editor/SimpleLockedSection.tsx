import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Eye, EyeOff, Layers, Lock } from 'lucide-react';
import { TemplateComponent } from '../../types/template';

export interface LockedTemplateSummaryItem {
  id: string;
  label: string;
  kindLabel: string;
}

interface SimpleLockedSectionProps {
  allowSubtitleVisibilityToggle: boolean;
  subtitlesVisible: boolean;
  hasSubtitleClips: boolean;
  lockedItems?: LockedTemplateSummaryItem[];
  optionalComponents?: TemplateComponent[];
  optionalEnabled?: Record<string, boolean>;
  onToggleOptional?: (componentId: string, enabled: boolean) => void;
  onToggleSubtitlesVisible: (visible: boolean) => void;
}

export const SimpleLockedSection: React.FC<SimpleLockedSectionProps> = ({
  allowSubtitleVisibilityToggle,
  subtitlesVisible,
  hasSubtitleClips,
  lockedItems = [],
  optionalComponents = [],
  optionalEnabled = {},
  onToggleOptional,
  onToggleSubtitlesVisible,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasLocked = lockedItems.length > 0 || hasSubtitleClips;
  const hasOptional = optionalComponents.length > 0 && Boolean(onToggleOptional);

  if (!hasLocked && !hasOptional) {
    return null;
  }

  return (
    <div className="rounded-2xl bg-[#131B33] border border-[#3A506B]/65 overflow-hidden transition-colors shadow-sm">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#192342] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#0B132B] border border-[#3A506B]/70 text-[#5BC0BE] flex items-center justify-center shrink-0">
            {hasLocked ? (
              <Lock className="w-[17px] h-[17px]" />
            ) : (
              <Layers className="w-[17px] h-[17px]" />
            )}
          </span>
          <div className="min-w-0">
            <span className="block text-[15px] font-display font-bold text-[#F1F5F9] truncate">
              {hasLocked ? 'Thành phần được bảo toàn theo mẫu' : 'Lớp tùy chọn trong mẫu'}
            </span>
            <span className="block text-[12.5px] text-[#9FB3C8] truncate">
              {hasLocked
                ? 'Nội dung, vị trí hoặc âm thanh do Admin khóa theo chuẩn mẫu'
                : `${optionalComponents.length} thành phần tùy chọn`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasLocked && (
            <span className="text-[12px] font-semibold text-[#5BC0BE] bg-[#0B132B] border border-[#3A506B] px-2 py-0.5 rounded-md hidden sm:inline">
              {lockedItems.length > 0 ? `${lockedItems.length} lớp khóa` : 'Đã khóa'}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-semibold border transition-colors ${
              isOpen
                ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                : 'bg-[#0B132B]/70 text-[#D8E2EE] border-[#3A506B] hover:border-[#5BC0BE]/70'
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
      </button>

      {isOpen && (
        <div className="px-5 pb-5 pt-3 border-t border-[#3A506B]/50 bg-[#0E1528] space-y-3">
          {hasLocked && (
            <>
              <p className="text-[13px] text-[#9FB3C8]">
                Các thành phần dưới đây được Admin khóa nội dung, vị trí hoặc âm thanh để giữ chuẩn mẫu.
              </p>

              {lockedItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {lockedItems.slice(0, 12).map((item) => (
                    <span
                      key={item.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1C2541] border border-[#3A506B]/80 text-[12px] text-[#E2E8F0]"
                    >
                      <Lock className="w-3 h-3 text-[#5BC0BE] shrink-0" />
                      <span className="font-medium truncate max-w-[180px]">{item.label}</span>
                      <span className="text-[10.5px] text-[#9FB3C8] shrink-0">· {item.kindLabel}</span>
                    </span>
                  ))}
                  {lockedItems.length > 12 && (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#1C2541] border border-[#3A506B]/80 text-[12px] text-[#9FB3C8]">
                      +{lockedItems.length - 12} lớp khác
                    </span>
                  )}
                </div>
              )}
            </>
          )}

          {allowSubtitleVisibilityToggle && hasSubtitleClips && (
            <div className="pt-2.5 border-t border-[#3A506B]/50 flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-[#E2E8F0]">
                Hiển thị phụ đề trên video
              </span>
              <button
                type="button"
                onClick={() => onToggleSubtitlesVisible(!subtitlesVisible)}
                className={`min-h-[38px] px-3 rounded-xl border text-[12.5px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  subtitlesVisible
                    ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                    : 'bg-[#1C2541] text-[#9FB3C8] border-[#3A506B] hover:border-[#5BC0BE]/70'
                }`}
              >
                {subtitlesVisible ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Đang bật</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Đang tắt</span>
                  </>
                )}
              </button>
            </div>
          )}

          {hasOptional && onToggleOptional && (
            <div className="pt-2.5 border-t border-[#3A506B]/50 space-y-2">
              <div className="text-[12.5px] font-semibold text-[#E2E8F0]">
                Thành phần tùy chọn (Bật / Tắt hiển thị)
              </div>
              <div className="space-y-1.5">
                {optionalComponents.map((op) => {
                  const isOn = optionalEnabled[op.id] !== false;
                  return (
                    <div
                      key={op.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#1C2541] border border-[#3A506B]/80"
                    >
                      <span className="text-[12.5px] font-medium text-[#F1F5F9] truncate">
                        {op.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleOptional(op.id, !isOn)}
                        className={`min-h-[32px] px-2.5 rounded-lg border text-[11.5px] font-semibold cursor-pointer shrink-0 transition-colors ${
                          isOn
                            ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                            : 'bg-[#0B132B]/70 text-[#9FB3C8] border-[#3A506B] hover:border-[#5BC0BE]/70'
                        }`}
                      >
                        {isOn ? 'Đang bật' : 'Đã tắt'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
