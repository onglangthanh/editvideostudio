import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Image as ImageIcon,
  Music,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { MediaAsset, MediaType } from '../types/studio';
import { createMediaAssetFromFile, detectMediaType } from '../utils/mediaProbe';
import { checkImportMemorySafety } from '../utils/memoryGuard';
import { formatFileSize, formatTimecode } from '../utils/timecode';

interface MediaLibraryPanelProps {
  media: MediaAsset[];
  onAddMediaAssets: (assets: MediaAsset[]) => void;
  onRemoveMediaAsset: (mediaId: string) => void;
  onAddToTimeline: (asset: MediaAsset) => void;
}

export const MediaLibraryPanel: React.FC<MediaLibraryPanelProps> = ({
  media,
  onAddMediaAssets,
  onRemoveMediaAsset,
  onAddToTimeline,
}) => {
  const [filter, setFilter] = useState<'all' | MediaType>('all');
  const [isImporting, setIsImporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'error' | 'warning';
    text: string;
  } | null>(null);

  const videoInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const allInputRef = useRef<HTMLInputElement>(null);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsImporting(true);
    setStatusMessage(null);

    const imported: MediaAsset[] = [];
    const currentMediaSnapshot = [...media];

    try {
      for (const file of Array.from(files)) {
        const detected = detectMediaType(file);
        if (!detected) {
          setStatusMessage({
            type: 'error',
            text: `Tệp "${file.name}" không đúng định dạng video/ảnh/âm thanh được hỗ trợ.`,
          });
          continue;
        }

        const memCheck = checkImportMemorySafety(file, [...currentMediaSnapshot, ...imported]);
        if (!memCheck.ok) {
          setStatusMessage({
            type: 'error',
            text: memCheck.message || 'Thiết bị không đủ bộ nhớ để nhập tệp này.',
          });
          continue;
        }
        if (memCheck.level === 'warning' && memCheck.message) {
          setStatusMessage({ type: 'warning', text: memCheck.message });
        }

        try {
          const asset = await createMediaAssetFromFile(file);
          imported.push(asset);
        } catch (err) {
          setStatusMessage({
            type: 'error',
            text: err instanceof Error ? err.message : `Lỗi khi đọc "${file.name}".`,
          });
        }
      }

      if (imported.length > 0) {
        onAddMediaAssets(imported);
      }
    } finally {
      setIsImporting(false);
    }
  };

  const filteredMedia = media.filter((m) => (filter === 'all' ? true : m.type === filter));

  return (
    <div
      className="flex flex-col h-full overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        multiple
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*"
        multiple
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/mpeg,audio/wav,audio/aac,audio/mp4,audio/ogg,audio/*"
        multiple
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={allInputRef}
        type="file"
        accept="video/*,image/*,audio/*"
        multiple
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Import Action Buttons */}
      <div className="p-3 border-b border-white/8 space-y-2.5 shrink-0">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            disabled={isImporting}
            onClick={() => videoInputRef.current?.click()}
            className="min-h-[42px] px-2 py-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#F5F5F7] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <Film className="w-4 h-4 text-[#D4A359]" />
            <span>Thêm Video</span>
          </button>
          <button
            type="button"
            disabled={isImporting}
            onClick={() => imageInputRef.current?.click()}
            className="min-h-[42px] px-2 py-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#F5F5F7] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <ImageIcon className="w-4 h-4 text-[#D4A359]" />
            <span>Thêm Ảnh</span>
          </button>
          <button
            type="button"
            disabled={isImporting}
            onClick={() => audioInputRef.current?.click()}
            className="min-h-[42px] px-2 py-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#F5F5F7] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <Music className="w-4 h-4 text-[#D4A359]" />
            <span>Thêm Nhạc</span>
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#111317] border border-white/6">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'video', label: 'Video' },
              { id: 'image', label: 'Logo/Ảnh' },
              { id: 'audio', label: 'Nhạc' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Warning / Error Banner */}
      {statusMessage && (
        <div
          className={`mx-3 mt-2.5 p-2.5 rounded-lg text-xs flex items-start gap-2 shrink-0 ${
            statusMessage.type === 'error'
              ? 'bg-red-500/15 border border-red-500/35 text-red-200'
              : 'bg-amber-500/15 border border-amber-500/35 text-amber-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{statusMessage.text}</span>
        </div>
      )}

      {/* Media List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {isImporting && (
          <div className="p-3 rounded-lg bg-[#1B1E25] border border-white/10 text-xs text-[#D4A359] text-center">
            Đang đọc thông số media từ thiết bị...
          </div>
        )}

        {filteredMedia.length === 0 && !isImporting ? (
          <button
            type="button"
            onClick={() => allInputRef.current?.click()}
            className="w-full py-10 px-4 rounded-xl border border-dashed border-white/15 hover:border-[#D4A359]/50 bg-[#111317]/60 flex flex-col items-center justify-center gap-2 text-center transition-colors cursor-pointer"
          >
            <Upload className="w-6 h-6 text-[#D4A359]" />
            <div className="text-xs font-medium text-[#F5F5F7]">
              Chưa có tệp nào trong thư viện
            </div>
            <div className="text-[11px] text-[#9CA3AF]">
              Nhấn để chọn hoặc kéo thả MP4, MOV, PNG, MP3 từ máy
            </div>
          </button>
        ) : (
          filteredMedia.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-tlvs-media', item.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              className="group rounded-xl border border-white/8 bg-[#14161B] hover:border-[#D4A359]/45 p-2 flex items-center gap-2.5 transition-colors"
            >
              {/* Thumbnail */}
              <div className="w-16 h-11 rounded-lg bg-[#0B0C0E] overflow-hidden shrink-0 flex items-center justify-center relative border border-white/8">
                {item.thumbnailUrl ? (
                  <img
                    src={item.thumbnailUrl}
                    alt={item.name}
                    className="w-full h-full object-cover"
                  />
                ) : item.type === 'audio' ? (
                  <Music className="w-5 h-5 text-[#D4A359]" />
                ) : (
                  <Film className="w-5 h-5 text-[#9CA3AF]" />
                )}
                {item.type !== 'image' && (
                  <span className="absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded bg-black/80 text-[10px] font-mono-tabular text-[#F5F5F7]">
                    {formatTimecode(item.duration, false)}
                  </span>
                )}
              </div>

              {/* Info */}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#F5F5F7] truncate" title={item.name}>
                  {item.name}
                </div>
                <div className="text-[11px] text-[#9CA3AF] flex items-center gap-1.5 mt-0.5 font-mono-tabular">
                  <span>
                    {item.type === 'video' ? 'Video' : item.type === 'image' ? 'Ảnh' : 'Âm thanh'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatFileSize(item.size)}</span>
                  {item.width && item.height ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.width}×{item.height}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Thêm vào Timeline"
                  onClick={() => onAddToTimeline(item)}
                  className="min-w-[34px] min-h-[34px] rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                </button>
                <button
                  type="button"
                  title="Xóa khỏi thư viện"
                  onClick={() => onRemoveMediaAsset(item.id)}
                  className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
