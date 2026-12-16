import React, { useEffect, useRef, useState } from 'react';
import {
  FolderKanban,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Sliders,
  X,
} from 'lucide-react';

interface StudioWorkspaceShellProps {
  topToolbar: React.ReactNode;
  leftPanel: React.ReactNode;
  leftTitle?: string;
  centerCanvas: React.ReactNode;
  bottomDock: React.ReactNode;
  bottomTitle?: string;
  rightPanel: React.ReactNode;
  rightTitle?: string;
  defaultLeftWidth?: number;
  defaultRightWidth?: number;
  defaultBottomHeight?: number;
  storageKeyPrefix?: string;
  /** Optional hook so parent can force open/close panels */
  leftOpenSignal?: number;
  rightOpenSignal?: number;
  bottomOpenSignal?: number;
  /** When true, bottomDock spans full viewport width below Left+Center+Right */
  fullWidthBottom?: boolean;
}

function readPersistedNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= min && raw <= max) return raw;
  } catch {
    // ignore
  }
  return fallback;
}

export const StudioWorkspaceShell: React.FC<StudioWorkspaceShellProps> = ({
  topToolbar,
  leftPanel,
  leftTitle = 'Tài nguyên & Điều hướng',
  centerCanvas,
  bottomDock,
  bottomTitle = 'Timeline & Lớp',
  rightPanel,
  rightTitle = 'Thuộc tính',
  defaultLeftWidth = 310,
  defaultRightWidth = 320,
  defaultBottomHeight = 232,
  storageKeyPrefix = 'studio_shell',
  leftOpenSignal,
  rightOpenSignal,
  bottomOpenSignal,
  fullWidthBottom = false,
}) => {
  const [viewportMode, setViewportMode] = useState<'desktop' | 'tablet' | 'mobile'>(() => {
    if (typeof window === 'undefined') return 'desktop';
    if (window.innerWidth >= 1024) return 'desktop';
    if (window.innerWidth >= 768) return 'tablet';
    return 'mobile';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      if (window.innerWidth >= 1024) setViewportMode('desktop');
      else if (window.innerWidth >= 768) setViewportMode('tablet');
      else setViewportMode('mobile');
    };
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [bottomOpen, setBottomOpen] = useState(true);

  const [tabletDrawer, setTabletDrawer] = useState<'none' | 'left' | 'right'>('none');
  const [mobileTab, setMobileTab] = useState<'canvas' | 'assets' | 'timeline' | 'props'>('canvas');

  const [leftWidth, setLeftWidth] = useState(() =>
    readPersistedNumber(`${storageKeyPrefix}_lw`, defaultLeftWidth, 250, 440)
  );
  const [rightWidth, setRightWidth] = useState(() =>
    readPersistedNumber(`${storageKeyPrefix}_rw`, defaultRightWidth, 260, 440)
  );
  const [bottomHeight, setBottomHeight] = useState(() =>
    readPersistedNumber(`${storageKeyPrefix}_bh`, defaultBottomHeight, 140, 420)
  );

  useEffect(() => {
    if (leftOpenSignal && leftOpenSignal > 0) {
      setLeftOpen(true);
      if (viewportMode === 'tablet') setTabletDrawer('left');
      if (viewportMode === 'mobile') setMobileTab('assets');
    }
  }, [leftOpenSignal, viewportMode]);

  useEffect(() => {
    if (rightOpenSignal && rightOpenSignal > 0) {
      setRightOpen(true);
      if (viewportMode === 'tablet') setTabletDrawer('right');
      if (viewportMode === 'mobile') setMobileTab('props');
    }
  }, [rightOpenSignal, viewportMode]);

  useEffect(() => {
    if (bottomOpenSignal && bottomOpenSignal > 0) {
      setBottomOpen(true);
      if (viewportMode === 'mobile') setMobileTab('timeline');
    }
  }, [bottomOpenSignal, viewportMode]);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const startResize = (
    axis: 'left' | 'right' | 'bottom',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = leftWidth;
    const startRight = rightWidth;
    const startBottom = bottomHeight;

    const onMove = (ev: PointerEvent) => {
      if (axis === 'left') {
        const next = Math.max(250, Math.min(440, startLeft + (ev.clientX - startX)));
        setLeftWidth(next);
        try {
          localStorage.setItem(`${storageKeyPrefix}_lw`, String(Math.round(next)));
        } catch {
          // ignore
        }
      } else if (axis === 'right') {
        const next = Math.max(260, Math.min(440, startRight - (ev.clientX - startX)));
        setRightWidth(next);
        try {
          localStorage.setItem(`${storageKeyPrefix}_rw`, String(Math.round(next)));
        } catch {
          // ignore
        }
      } else {
        const maxH = containerRef.current
          ? Math.max(240, Math.round(containerRef.current.clientHeight * 0.56))
          : 420;
        const next = Math.max(140, Math.min(maxH, startBottom - (ev.clientY - startY)));
        setBottomHeight(next);
        try {
          localStorage.setItem(`${storageKeyPrefix}_bh`, String(Math.round(next)));
        } catch {
          // ignore
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (viewportMode === 'mobile') {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
        <div className="shrink-0">{topToolbar}</div>

        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {mobileTab === 'canvas' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{centerCanvas}</div>
          )}
          {mobileTab === 'assets' && (
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-[#101218]">
              {leftPanel}
            </div>
          )}
          {mobileTab === 'timeline' && (
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-[#101218]">
              {bottomDock}
            </div>
          )}
          {mobileTab === 'props' && (
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-[#101218]">
              {rightPanel}
            </div>
          )}
        </div>

        <nav
          aria-label="Điều hướng màn hình nhỏ"
          className="shrink-0 grid grid-cols-4 border-t border-white/[0.08] bg-[#101218] px-1 py-1 gap-1"
        >
          {(
            [
              { id: 'canvas', label: 'Canvas', icon: Layers },
              { id: 'assets', label: 'Tài nguyên', icon: FolderKanban },
              { id: 'timeline', label: 'Timeline', icon: Layers },
              { id: 'props', label: 'Thuộc tính', icon: Sliders },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                className={`min-h-[42px] rounded-md flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium cursor-pointer ${
                  active
                    ? 'bg-[#D4A359]/18 text-[#E4B872]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden relative"
    >
      {/* ZONE A: Top Toolbar */}
      <div className="shrink-0">{topToolbar}</div>

      {/* BODY: Left Panel + Center/Bottom + Right Panel */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* ZONE B: Left Panel (Desktop docked; Tablet collapsible drawer) */}
        {viewportMode === 'desktop' ? (
          leftOpen ? (
            <>
              <aside
                style={{ width: `${leftWidth}px` }}
                className="shrink-0 h-full flex flex-col bg-[#101218] border-r border-white/[0.08] overflow-hidden"
              >
                <div className="h-8 px-2.5 border-b border-white/[0.06] bg-[#13161E] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9CA3AF] truncate">
                    {leftTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLeftOpen(false)}
                    title="Thu gọn bảng Tài nguyên"
                    className="w-6 h-6 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <PanelLeftClose className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                  {leftPanel}
                </div>
              </aside>
              <div
                role="separator"
                aria-orientation="vertical"
                title="Kéo để chỉnh độ rộng bảng Tài nguyên"
                onPointerDown={(e) => startResize('left', e)}
                className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#D4A359]/45 transition-colors"
              />
            </>
          ) : (
            <div className="w-9 shrink-0 h-full bg-[#101218] border-r border-white/[0.08] flex flex-col items-center py-2 gap-2">
              <button
                type="button"
                onClick={() => setLeftOpen(true)}
                title={`Mở ${leftTitle}`}
                className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[#E4B872] flex items-center justify-center cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )
        ) : null}

        {/* CENTER + BOTTOM STACK (Zones C & E) */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#0B0C0E]">
          {viewportMode === 'tablet' && (
            <div className="h-8 px-2.5 border-b border-white/[0.08] bg-[#101218] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTabletDrawer((v) => (v === 'left' ? 'none' : 'left'))}
                className={`h-6 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                  tabletDrawer === 'left'
                    ? 'bg-[#D4A359] text-[#0B0C0E]'
                    : 'bg-white/[0.06] text-[#D1D5DB]'
                }`}
              >
                <FolderKanban className="w-3 h-3" />
                <span>{leftTitle}</span>
              </button>
              <button
                type="button"
                onClick={() => setTabletDrawer((v) => (v === 'right' ? 'none' : 'right'))}
                className={`h-6 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                  tabletDrawer === 'right'
                    ? 'bg-[#D4A359] text-[#0B0C0E]'
                    : 'bg-white/[0.06] text-[#D1D5DB]'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span>{rightTitle}</span>
              </button>
            </div>
          )}

          {/* ZONE C: Center Canvas / Preview */}
          <div className="flex-1 min-h-[210px] flex flex-col overflow-hidden relative">
            {centerCanvas}
          </div>

          {/* ZONE E: Bottom Timeline & Layers Dock (inside center column when not fullWidthBottom) */}
          {!fullWidthBottom &&
            (bottomOpen ? (
              <>
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  title="Kéo để chỉnh chiều cao Timeline / Layers"
                  onPointerDown={(e) => startResize('bottom', e)}
                  className="h-1 shrink-0 cursor-row-resize bg-white/[0.05] hover:bg-[#D4A359]/50 transition-colors"
                />
                <section
                  style={{ height: `${bottomHeight}px` }}
                  className="shrink-0 flex flex-col bg-[#101218] border-t border-white/[0.08] overflow-hidden"
                >
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
                    {bottomDock}
                    <button
                      type="button"
                      onClick={() => setBottomOpen(false)}
                      title={`Thu gọn ${bottomTitle}`}
                      className="absolute top-1.5 right-2 z-20 w-6 h-6 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </section>
              </>
            ) : (
              <div className="h-8 px-3 shrink-0 bg-[#101218] border-t border-white/[0.08] flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#9CA3AF] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                  {bottomTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setBottomOpen(true)}
                  className="h-6 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#E4B872] font-medium cursor-pointer"
                >
                  Mở {bottomTitle}
                </button>
              </div>
            ))}
        </div>

        {/* ZONE D: Right Panel (Contextual Properties) */}
        {viewportMode === 'desktop' ? (
          rightOpen ? (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                title="Kéo để chỉnh độ rộng bảng Thuộc tính"
                onPointerDown={(e) => startResize('right', e)}
                className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#D4A359]/45 transition-colors"
              />
              <aside
                style={{ width: `${rightWidth}px` }}
                className="shrink-0 h-full flex flex-col bg-[#101218] border-l border-white/[0.08] overflow-hidden"
              >
                <div className="h-8 px-2.5 border-b border-white/[0.06] bg-[#13161E] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9CA3AF] truncate">
                    {rightTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRightOpen(false)}
                    title="Thu gọn bảng Thuộc tính"
                    className="w-6 h-6 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <PanelRightClose className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                  {rightPanel}
                </div>
              </aside>
            </>
          ) : (
            <div className="w-9 shrink-0 h-full bg-[#101218] border-l border-white/[0.08] flex flex-col items-center py-2 gap-2">
              <button
                type="button"
                onClick={() => setRightOpen(true)}
                title={`Mở ${rightTitle}`}
                className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[#E4B872] flex items-center justify-center cursor-pointer"
              >
                <PanelRightOpen className="w-4 h-4" />
              </button>
            </div>
          )
        ) : null}

        {/* Tablet Slide-Over Drawers */}
        {viewportMode === 'tablet' && tabletDrawer !== 'none' && (
          <div
            className="absolute inset-0 z-40 bg-black/50 flex"
            onClick={() => setTabletDrawer('none')}
          >
            {tabletDrawer === 'left' && (
              <aside
                className="w-[320px] max-w-[85vw] h-full bg-[#101218] border-r border-white/[0.1] flex flex-col shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="h-9 px-3 border-b border-white/[0.08] flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">{leftTitle}</span>
                  <button
                    type="button"
                    onClick={() => setTabletDrawer('none')}
                    className="w-7 h-7 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{leftPanel}</div>
              </aside>
            )}
            <div className="flex-1" />
            {tabletDrawer === 'right' && (
              <aside
                className="w-[330px] max-w-[85vw] h-full bg-[#101218] border-l border-white/[0.1] flex flex-col shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="h-9 px-3 border-b border-white/[0.08] flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">{rightTitle}</span>
                  <button
                    type="button"
                    onClick={() => setTabletDrawer('none')}
                    className="w-7 h-7 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{rightPanel}</div>
              </aside>
            )}
          </div>
        )}
      </div>

      {/* ZONE E (Full Viewport Width): Bottom Timeline & Batch Dock */}
      {fullWidthBottom &&
        (bottomOpen ? (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              title="Kéo để chỉnh chiều cao Timeline / Danh sách Batch"
              onPointerDown={(e) => startResize('bottom', e)}
              className="h-1 w-full shrink-0 cursor-row-resize bg-white/[0.05] hover:bg-[#D4A359]/50 transition-colors"
            />
            <section
              style={{ height: `${bottomHeight}px` }}
              className="w-full shrink-0 flex flex-col bg-[#101218] border-t border-white/[0.08] overflow-hidden"
            >
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
                {bottomDock}
                <button
                  type="button"
                  onClick={() => setBottomOpen(false)}
                  title={`Thu gọn ${bottomTitle}`}
                  className="absolute top-1.5 right-2 z-20 w-6 h-6 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          </>
        ) : (
          <div className="h-8 px-3 w-full shrink-0 bg-[#101218] border-t border-white/[0.08] flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#9CA3AF] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
              {bottomTitle}
            </span>
            <button
              type="button"
              onClick={() => setBottomOpen(true)}
              className="h-6 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#E4B872] font-medium cursor-pointer"
            >
              Mở {bottomTitle}
            </button>
          </div>
        ))}
    </div>
  );
};
