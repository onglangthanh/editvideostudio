import React from 'react';
import { Minus, Move, Plus, RotateCcw } from 'lucide-react';
import { AspectRatio } from '../../types/studio';

interface VisualPositionSizeControlsProps {
  title?: string;
  x: number;
  y: number;
  scale: number;
  minScale?: number;
  maxScale?: number;
  aspectRatio?: AspectRatio;
  isCanvasSelected?: boolean;
  onChangePosition: (x: number, y: number) => void;
  onChangeScale: (scale: number) => void;
  onFocusCanvas?: () => void;
  onReset?: () => void;
}

const ANCHOR_ROWS = [
  { rowLabel: 'Trên', y: 16 },
  { rowLabel: 'Giữa', y: 50 },
  { rowLabel: 'Dưới', y: 82 },
] as const;

const ANCHOR_COLS = [
  { colLabel: 'Trái', x: 24 },
  { colLabel: 'Giữa', x: 50 },
  { colLabel: 'Phải', x: 76 },
] as const;

export const VisualPositionSizeControls: React.FC<VisualPositionSizeControlsProps> = ({
  title = 'Vị trí & Kích thước',
  x,
  y,
  scale,
  minScale = 0.5,
  maxScale = 2.0,
  aspectRatio = '16:9',
  isCanvasSelected = false,
  onChangePosition,
  onChangeScale,
  onFocusCanvas,
  onReset,
}) => {
  const scalePercent = Math.round(scale * 100);
  const clampedDotX = Math.max(8, Math.min(92, x));
  const clampedDotY = Math.max(8, Math.min(92, y));

  const frameBoxClass =
    aspectRatio === '9:16'
      ? 'w-[68px] h-[112px]'
      : aspectRatio === '4:5'
      ? 'w-[80px] h-[100px]'
      : aspectRatio === '1:1'
      ? 'w-[92px] h-[92px]'
      : 'w-[122px] h-[74px]';

  const stepScale = (delta: number) => {
    const next = Math.max(
      minScale,
      Math.min(maxScale, Math.round((scale + delta) * 100) / 100)
    );
    onChangeScale(next);
  };

  return (
    <div className="p-3.5 rounded-xl bg-[#142038] border border-[#3A506B]/70 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-[#F1F5F9]">{title}</span>
        <div className="flex items-center gap-1.5">
          {onFocusCanvas && (
            <button
              type="button"
              onClick={onFocusCanvas}
              className={`min-h-[30px] px-2.5 rounded-lg border text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                isCanvasSelected
                  ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                  : 'bg-[#1C2541] hover:bg-[#27365B] text-[#E2E8F0] border-[#3A506B]'
              }`}
            >
              <Move className="w-3 h-3" />
              <span>{isCanvasSelected ? 'Đang chọn trên video' : 'Kéo trên video'}</span>
            </button>
          )}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              title="Khôi phục vị trí và kích thước mặc định"
              className="min-h-[30px] px-2 rounded-lg bg-[#1C2541] hover:bg-[#27365B] border border-[#3A506B] text-[11.5px] font-medium text-[#9FB3C8] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Đặt lại</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
        {/* Mini visual screen anchor grid */}
        <div className="flex items-center justify-center shrink-0">
          <div
            className={`relative ${frameBoxClass} rounded-xl bg-[#0B132B] border border-[#3A506B] p-1.5 grid grid-cols-3 grid-rows-3 gap-1 shadow-inner`}
          >
            {/* Live exact position dot */}
            <span
              style={{
                left: `${clampedDotX}%`,
                top: `${clampedDotY}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#5BC0BE] ring-2 ring-[#5BC0BE]/40 shadow z-10"
            />
            {ANCHOR_ROWS.map((row) =>
              ANCHOR_COLS.map((col) => {
                const isNear =
                  Math.abs(x - col.x) <= 13 && Math.abs(y - row.y) <= 16;
                return (
                  <button
                    key={`${row.rowLabel}_${col.colLabel}`}
                    type="button"
                    onClick={() => onChangePosition(col.x, row.y)}
                    title={`${row.rowLabel} - ${col.colLabel} (${col.x}%, ${row.y}%)`}
                    className={`rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                      isNear
                        ? 'bg-[#5BC0BE]/25 border border-[#5BC0BE]/80'
                        : 'bg-[#1C2541]/80 hover:bg-[#3A506B]/60 border border-transparent'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]/55" />
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Size slider & coordinate readout */}
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="font-semibold text-[#CBD5E1]">Kích thước</span>
            <span className="font-mono-tabular font-semibold text-[#5BC0BE] bg-[#0B132B] border border-[#3A506B] px-2 py-0.5 rounded-md">
              {scalePercent}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => stepScale(-0.1)}
              aria-label="Giảm kích thước"
              className="w-8 h-8 rounded-lg bg-[#1C2541] hover:bg-[#27365B] border border-[#3A506B] text-[#E2E8F0] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={Math.round(minScale * 100)}
              max={Math.round(maxScale * 100)}
              step={5}
              value={scalePercent}
              onChange={(e) => onChangeScale(Number(e.target.value) / 100)}
              aria-label="Kích thước"
              className="flex-1 accent-[#5BC0BE] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => stepScale(0.1)}
              aria-label="Tăng kích thước"
              className="w-8 h-8 rounded-lg bg-[#1C2541] hover:bg-[#27365B] border border-[#3A506B] text-[#E2E8F0] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#9FB3C8]">
            <span>Chạm ô lưới hoặc kéo góc trực tiếp trên video</span>
            <span className="font-mono-tabular shrink-0 text-[#CBD5E1]">
              {Math.round(x)}% · {Math.round(y)}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
