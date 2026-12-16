import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

interface MobileDrawerProps {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  keepTopPreviewVisible?: boolean;
  collapsible?: boolean;
  children: React.ReactNode;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({
  isOpen,
  title,
  onClose,
  keepTopPreviewVisible = false,
  collapsible = false,
  children,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number;
    keyboardInset: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setExpanded(false);
      return;
    }
    if (typeof window === 'undefined' || !window.visualViewport) return;

    const update = () => {
      const vv = window.visualViewport;
      if (!vv) return;
      const keyboardInset = Math.max(
        0,
        Math.round(window.innerHeight - vv.height - vv.offsetTop)
      );
      const nextH = Math.round(vv.height);
      setViewportMetrics((prev) =>
        prev && prev.height === nextH && prev.keyboardInset === keyboardInset
          ? prev
          : { height: nextH, keyboardInset }
      );
    };

    update();
    const vv = window.visualViewport;
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isKeyboardOpen = (viewportMetrics?.keyboardInset ?? 0) > 80;
  const maxHeightCss = viewportMetrics
    ? keepTopPreviewVisible
      ? isKeyboardOpen
        ? `${Math.max(190, Math.round(viewportMetrics.height * 0.48))}px`
        : expanded
        ? `${Math.round(viewportMetrics.height * 0.72)}px`
        : `${Math.round(viewportMetrics.height * 0.44)}px`
      : `${Math.round(viewportMetrics.height * 0.88)}px`
    : keepTopPreviewVisible
    ? expanded
      ? '72dvh'
      : '44dvh'
    : '85dvh';

  return (
    <div
      className={`fixed inset-0 z-40 md:hidden flex flex-col justify-end ${
        keepTopPreviewVisible ? 'bg-black/10 pointer-events-none' : 'bg-black/60 backdrop-blur-xs'
      }`}
      style={
        viewportMetrics?.keyboardInset
          ? { paddingBottom: `${viewportMetrics.keyboardInset}px` }
          : undefined
      }
    >
      <div
        className={`absolute inset-0 ${keepTopPreviewVisible ? 'pointer-events-none' : ''}`}
        onClick={keepTopPreviewVisible ? undefined : onClose}
        aria-hidden="true"
      />
      <div
        style={{ maxHeight: maxHeightCss, height: keepTopPreviewVisible ? maxHeightCss : undefined }}
        className="pointer-events-auto relative w-full bg-[#14161B] border-t border-white/15 rounded-t-2xl shadow-2xl flex flex-col overflow-hidden pb-safe transition-[height,max-height] duration-200"
      >
        <div className="flex items-center justify-center pt-1.5 pb-0.5 shrink-0">
          {collapsible || keepTopPreviewVisible ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Thu gọn bảng công cụ' : 'Mở rộng bảng công cụ'}
              className="px-4 py-1 flex items-center justify-center cursor-pointer"
            >
              <span className="w-10 h-1 rounded-full bg-white/30" />
            </button>
          ) : (
            <div className="w-10 h-1 rounded-full bg-white/25" />
          )}
        </div>
        <div className="px-3.5 py-1.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-xs sm:text-sm font-semibold text-[#F5F5F7] truncate min-w-0">
            {title}
          </h3>
          <div className="flex items-center gap-1 shrink-0">
            {(collapsible || keepTopPreviewVisible) && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? 'Thu gọn để xem video lớn hơn' : 'Mở rộng bảng chỉnh sửa'}
                aria-label={expanded ? 'Thu gọn bảng' : 'Mở rộng bảng'}
                className="min-w-[36px] min-h-[36px] px-2 rounded-xl bg-[#1B1E25] hover:bg-white/10 text-[11px] font-medium text-[#E8C587] flex items-center justify-center gap-1 cursor-pointer"
              >
                {expanded ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Thu gọn</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Mở rộng</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng bảng"
              className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div
          className="flex-1 min-h-0 overflow-y-auto"
          onFocusCapture={(e) => {
            const target = e.target as HTMLElement | null;
            if (
              target &&
              (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
            ) {
              window.setTimeout(() => {
                target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
              }, 120);
            }
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};
