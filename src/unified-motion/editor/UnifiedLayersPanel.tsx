import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Folder,
  Group,
  Image,
  Lock,
  Minus,
  Shapes,
  Spline,
  Trash2,
  Type,
  Ungroup,
  Unlock,
} from 'lucide-react';
import { UniversalLayerRecord } from '../universalTypes';
import { normalizeLayerZOrder } from './layerOperations';

interface UnifiedLayersPanelProps {
  layers: UniversalLayerRecord[];
  selectedLayerIds: string[];
  onSelectLayers: (ids: string[]) => void;
  onCommitLayers: (updater: (layers: UniversalLayerRecord[]) => UniversalLayerRecord[]) => void;
  onDuplicateLayer: (layerId: string) => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
}

function getLayerIcon(type: UniversalLayerRecord['type']) {
  switch (type) {
    case 'text':
      return <Type className="w-3.5 h-3.5 text-[#E4B872] shrink-0" />;
    case 'line':
      return <Minus className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'svg_path':
      return <Spline className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'image':
    case 'logo':
      return <Image className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    case 'group':
      return <Folder className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
    default:
      return <Shapes className="w-3.5 h-3.5 text-zinc-300 shrink-0" />;
  }
}

export const UnifiedLayersPanel: React.FC<UnifiedLayersPanelProps> = ({
  layers,
  selectedLayerIds,
  onSelectLayers,
  onCommitLayers,
  onDuplicateLayer,
  onGroupSelected,
  onUngroupSelected,
}) => {
  const ordered = [...layers].sort((a, b) => b.zIndex - a.zIndex);
  const selectedSet = new Set(selectedLayerIds);

  const moveZ = (layerId: string, delta: 1 | -1) => {
    onCommitLayers((prev) => {
      const sorted = [...prev].sort((a, b) => a.zIndex - b.zIndex);
      const idx = sorted.findIndex((l) => l.id === layerId);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return prev;
      const copy = [...sorted];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return copy.map((l, i) => ({ ...l, zIndex: i + 1 }));
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0 text-xs">
      {/* Header Actions */}
      <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <span className="font-semibold text-[#F5F5F7] tabular-nums">
          Layers ({layers.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={selectedLayerIds.length < 2}
            onClick={onGroupSelected}
            title="Nhóm các layer đang chọn"
            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 text-[11px] text-[#E2E8F0] flex items-center gap-1 cursor-pointer"
          >
            <Group className="w-3 h-3" />
            <span>Nhóm</span>
          </button>
          <button
            type="button"
            disabled={selectedLayerIds.length === 0}
            onClick={onUngroupSelected}
            title="Tách nhóm"
            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 text-[11px] text-[#E2E8F0] flex items-center gap-1 cursor-pointer"
          >
            <Ungroup className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Layer Tree */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {ordered.map((layer) => {
          const isSelected = selectedSet.has(layer.id);
          const isChild = Boolean(layer.groupId);
          return (
            <div
              key={layer.id}
              onClick={(e) => {
                if (e.shiftKey) {
                  onSelectLayers(
                    isSelected
                      ? selectedLayerIds.filter((id) => id !== layer.id)
                      : [...selectedLayerIds, layer.id]
                  );
                } else {
                  onSelectLayers([layer.id]);
                }
              }}
              className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                isChild ? 'ml-4' : ''
              } ${
                isSelected
                  ? 'bg-[#D4A359]/15 border-[#D4A359]/60 text-white'
                  : 'bg-[#14171F]/70 border-transparent hover:border-white/10 text-[#CBD5E1]'
              } ${!layer.visible ? 'opacity-50' : ''}`}
            >
              {getLayerIcon(layer.type)}
              <span className="flex-1 min-w-0 truncate text-[11.5px] font-medium">
                {layer.name}
              </span>

              <div
                className="flex items-center gap-0.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => moveZ(layer.id, 1)}
                  title="Đưa lên trên"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10 opacity-70 group-hover:opacity-100"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => moveZ(layer.id, -1)}
                  title="Đưa xuống dưới"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10 opacity-70 group-hover:opacity-100"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onCommitLayers((prev) =>
                      prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l))
                    )
                  }
                  title={layer.visible ? 'Ẩn layer' : 'Hiện layer'}
                  className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10"
                >
                  {layer.visible ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <EyeOff className="w-3 h-3 text-rose-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onCommitLayers((prev) =>
                      prev.map((l) => (l.id === layer.id ? { ...l, locked: !l.locked } : l))
                    )
                  }
                  title={layer.locked ? 'Mở khóa' : 'Khóa'}
                  className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10"
                >
                  {layer.locked ? (
                    <Lock className="w-3 h-3 text-amber-300" />
                  ) : (
                    <Unlock className="w-3 h-3 opacity-60" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateLayer(layer.id)}
                  title="Nhân bản layer"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10 opacity-70 group-hover:opacity-100"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCommitLayers((prev) =>
                      normalizeLayerZOrder(
                        prev
                          .filter((l) => l.id !== layer.id)
                          .map((l) =>
                            l.groupId === layer.id ? { ...l, groupId: undefined } : l
                          )
                      )
                    );
                    onSelectLayers(selectedLayerIds.filter((id) => id !== layer.id));
                  }}
                  title="Xóa layer"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-rose-400 hover:bg-rose-500/15 opacity-70 group-hover:opacity-100"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
