import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  Music,
  Play,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { MediaAsset } from '../../types/studio';
import { BrandAssetItem, TemplateMusicOverrideDraft } from '../../types/template';
import { createMediaAssetFromFile } from '../../utils/mediaProbe';

interface SimpleMusicSectionProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  musicOverride: TemplateMusicOverrideDraft;
  libraryMusicAssets: BrandAssetItem[];
  customAudioAssets: MediaAsset[];
  templateMusicName: string;
  templateMusicUrl?: string;
  hasForegroundVoice: boolean;
  allowDuckingConfig: boolean;
  allowReplaceMusic?: boolean;
  allowVolumeChange?: boolean;
  onChangeMusic: (next: TemplateMusicOverrideDraft) => void;
  onAddCustomAudioAsset: (asset: MediaAsset) => void;
}

export const SimpleMusicSection: React.FC<SimpleMusicSectionProps> = ({
  isOpen,
  onToggleOpen,
  musicOverride,
  libraryMusicAssets,
  customAudioAssets,
  templateMusicName,
  templateMusicUrl,
  hasForegroundVoice,
  allowDuckingConfig,
  allowReplaceMusic = true,
  allowVolumeChange = true,
  onChangeMusic,
  onAddCustomAudioAsset,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const selectedLibraryItem = useMemo(
    () => libraryMusicAssets.find((a) => a.id === musicOverride.brandAssetId),
    [libraryMusicAssets, musicOverride.brandAssetId]
  );

  const selectedCustomItem = useMemo(
    () => customAudioAssets.find((a) => a.id === musicOverride.customMediaId),
    [customAudioAssets, musicOverride.customMediaId]
  );

  const activeTrackLabel = useMemo(() => {
    if (musicOverride.mode === 'library' && selectedLibraryItem) {
      return selectedLibraryItem.name;
    }
    if (musicOverride.mode === 'custom' && (selectedCustomItem || musicOverride.customName)) {
      return selectedCustomItem?.name || musicOverride.customName || 'Nhạc tải lên';
    }
    return templateMusicName || 'Template Music';
  }, [musicOverride, selectedLibraryItem, selectedCustomItem, templateMusicName]);

  const activeAudioUrl = useMemo(() => {
    if (musicOverride.mode === 'library') return selectedLibraryItem?.objectUrl;
    if (musicOverride.mode === 'custom') return selectedCustomItem?.objectUrl;
    return templateMusicUrl;
  }, [musicOverride.mode, selectedLibraryItem, selectedCustomItem, templateMusicUrl]);

  const stopAudition = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setIsAuditioning(false);
  };

  useEffect(() => {
    return () => {
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (audioElRef.current && isAuditioning) {
      audioElRef.current.volume = Math.max(0, Math.min(1, musicOverride.volume));
    }
  }, [musicOverride.volume, isAuditioning]);

  useEffect(() => {
    stopAudition();
  }, [activeAudioUrl]);

  const toggleAudition = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isAuditioning) {
      stopAudition();
      return;
    }
    if (!activeAudioUrl) return;
    try {
      if (!audioElRef.current) {
        audioElRef.current = new Audio();
      }
      audioElRef.current.src = activeAudioUrl;
      audioElRef.current.volume = Math.max(0, Math.min(1, musicOverride.volume));
      audioElRef.current.onended = () => setIsAuditioning(false);
      await audioElRef.current.play();
      setIsAuditioning(true);
    } catch {
      setIsAuditioning(false);
    }
  };

  const handleUploadCustomMusic = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const asset = await createMediaAssetFromFile(file, false);
      if (asset.type !== 'audio') {
        throw new Error('Vui lòng chọn tệp âm thanh (MP3, WAV, M4A, AAC).');
      }
      onAddCustomAudioAsset(asset);
      onChangeMusic({
        ...musicOverride,
        mode: 'custom',
        customMediaId: asset.id,
        customName: asset.name,
        loop: false,
      });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể đọc tệp nhạc vừa chọn.'
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#17213B] border border-[#3A506B]/75 overflow-hidden transition-colors shadow-sm">
      <div
        onClick={onToggleOpen}
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleOpen();
          }
        }}
        className="w-full px-5 py-4 flex flex-col gap-2.5 text-left hover:bg-[#1E2B4C] transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0B132B] border border-[#3A506B]/70 text-[#5BC0BE] flex items-center justify-center shrink-0">
              <Music className="w-[17px] h-[17px]" />
            </span>
            <div className="min-w-0">
              <span className="block text-[15px] font-display font-bold text-[#F1F5F9] truncate">
                Nhạc nền
              </span>
              <span className="block text-[12.5px] text-[#9FB3C8] truncate">
                Nhạc hiện tại:{' '}
                <strong className="font-semibold text-[#F1F5F9]">
                  {activeTrackLabel}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[12px] font-mono-tabular font-semibold text-[#5BC0BE] bg-[#0B132B] border border-[#3A506B] px-2 py-0.5 rounded-md">
              {Math.round(musicOverride.volume * 100)}%
            </span>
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
        </div>

        {!isOpen && (
          <div className="pt-0.5">
            <span className="w-full min-h-[42px] px-4 rounded-xl bg-[#0B132B]/75 border border-[#3A506B]/80 text-[13.5px] font-semibold text-[#E2E8F0] flex items-center justify-center">
              {allowReplaceMusic ? 'Thay nhạc & âm lượng' : 'Chỉnh âm lượng nhạc nền'}
            </span>
          </div>
        )}
      </div>

      {isOpen && (
        <div className="px-5 pb-5 pt-3 border-t border-[#3A506B]/55 bg-[#11192E] space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
            className="hidden"
            onChange={handleUploadCustomMusic}
          />

          {allowReplaceMusic ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() =>
                  onChangeMusic({
                    ...musicOverride,
                    mode: 'template',
                  })
                }
                className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  musicOverride.mode === 'template'
                    ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                    : 'bg-[#1C2541] text-[#D8E2EE] border-[#3A506B] hover:border-[#5BC0BE]/70'
                }`}
              >
                Giữ nhạc mẫu
              </button>

              <button
                type="button"
                onClick={() => {
                  const firstLib = libraryMusicAssets[0];
                  onChangeMusic({
                    ...musicOverride,
                    mode: 'library',
                    brandAssetId: musicOverride.brandAssetId || firstLib?.id,
                    loop: false,
                  });
                }}
                disabled={libraryMusicAssets.length === 0}
                className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold cursor-pointer whitespace-nowrap transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  musicOverride.mode === 'library'
                    ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                    : 'bg-[#1C2541] text-[#D8E2EE] border-[#3A506B] hover:border-[#5BC0BE]/70'
                }`}
              >
                Kho nhạc ({libraryMusicAssets.length})
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className={`min-h-[44px] px-3 rounded-xl border text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  musicOverride.mode === 'custom'
                    ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                    : 'bg-[#1C2541] text-[#D8E2EE] border-[#3A506B] hover:border-[#5BC0BE]/70'
                }`}
              >
                {uploading ? (
                  <Loader2
                    className={`w-4 h-4 animate-spin ${
                      musicOverride.mode === 'custom' ? 'text-[#0B132B]' : 'text-[#5BC0BE]'
                    }`}
                  />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Tải nhạc lên</span>
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[#0B132B]/70 border border-[#3A506B] flex items-center gap-2 text-[12.5px] text-[#9FB3C8]">
              <Lock className="w-4 h-4 shrink-0 text-[#5BC0BE]" />
              <span>File nhạc nền được Admin cố định theo mẫu (không được thay bài khác).</span>
            </div>
          )}

          {allowReplaceMusic && musicOverride.mode === 'library' && libraryMusicAssets.length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#9FB3C8]">
                Chọn bản nhạc trong kho
              </label>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {libraryMusicAssets.map((item) => {
                  const isSel = musicOverride.brandAssetId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        onChangeMusic({
                          ...musicOverride,
                          mode: 'library',
                          brandAssetId: item.id,
                          loop: false,
                        })
                      }
                      className={`w-full min-h-[40px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left text-[13px] cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                          : 'bg-[#1C2541] text-[#E2E8F0] border-[#3A506B] hover:border-[#5BC0BE]/70'
                      }`}
                    >
                      <span className="truncate font-medium">{item.name}</span>
                      {item.duration ? (
                        <span className="text-[11.5px] font-mono-tabular opacity-80 shrink-0">
                          {Math.round(item.duration)}s
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {allowReplaceMusic && musicOverride.mode === 'custom' && customAudioAssets.length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-[12.5px] font-semibold text-[#9FB3C8]">
                Nhạc đã tải lên
              </label>
              <div className="space-y-1.5">
                {customAudioAssets.map((item) => {
                  const isSel = musicOverride.customMediaId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        onChangeMusic({
                          ...musicOverride,
                          mode: 'custom',
                          customMediaId: item.id,
                          customName: item.name,
                          loop: false,
                        })
                      }
                      className={`w-full min-h-[40px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left text-[13px] cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                          : 'bg-[#1C2541] text-[#E2E8F0] border-[#3A506B] hover:border-[#5BC0BE]/70'
                      }`}
                    >
                      <span className="truncate font-medium">{item.name}</span>
                      <span className="text-[11.5px] font-mono-tabular opacity-80 shrink-0">
                        {Math.round(item.duration)}s
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {uploadError && (
            <div className="text-xs text-red-200 bg-red-950/50 border border-red-400/40 rounded-xl px-3 py-2">
              {uploadError}
            </div>
          )}

          {/* Volume + Preview playback */}
          <div className="p-3.5 rounded-xl bg-[#1C2541] border border-[#3A506B]/75 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E2E8F0]">
                <Volume2 className="w-4 h-4 text-[#5BC0BE]" />
                <span>Âm lượng nhạc nền</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-[12.5px] font-mono-tabular font-semibold text-[#5BC0BE]">
                  {Math.round(musicOverride.volume * 100)}%
                </span>
                {activeAudioUrl && (
                  <button
                    type="button"
                    onClick={toggleAudition}
                    className="min-h-[34px] px-3 rounded-lg bg-[#5BC0BE] hover:bg-[#49B0AE] text-[#0B132B] text-[12px] font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                  >
                    {isAuditioning ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span>Dừng nghe</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" />
                        <span>Nghe thử</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              disabled={!allowVolumeChange}
              value={musicOverride.volume}
              onChange={(e) =>
                onChangeMusic({
                  ...musicOverride,
                  volume: Number(e.target.value),
                })
              }
              className="w-full accent-[#5BC0BE] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            />
            {!allowVolumeChange && (
              <div className="text-[11px] text-[#9FB3C8]">
                Mức âm lượng nhạc nền đã được Admin cố định.
              </div>
            )}
          </div>

          {/* Automatic Music Ducking & Explicit Loop options */}
          <div className="space-y-2.5">
            {allowDuckingConfig && (
              <div className="p-3.5 rounded-xl bg-[#1C2541] border border-[#3A506B]/75 space-y-2.5">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#F1F5F9]">
                      Tự động giảm nhạc khi có giọng nói
                    </div>
                    <div className="text-[11.5px] text-[#9FB3C8]">
                      {hasForegroundVoice
                        ? 'Bảo toàn giọng đọc rõ nét khi trùng nhạc nền.'
                        : 'Áp dụng tự động nếu video hoặc mẫu có giọng đọc.'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={musicOverride.duckingEnabled}
                    onChange={(e) =>
                      onChangeMusic({
                        ...musicOverride,
                        duckingEnabled: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-[#5BC0BE] cursor-pointer shrink-0"
                  />
                </label>

                {musicOverride.duckingEnabled && (
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center justify-between text-[12px] text-[#9FB3C8]">
                      <span>Mức giảm nhạc nền</span>
                      <span className="font-mono-tabular font-semibold text-[#5BC0BE]">
                        -{Math.round(musicOverride.duckingAmount * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={musicOverride.duckingAmount}
                      onChange={(e) =>
                        onChangeMusic({
                          ...musicOverride,
                          duckingAmount: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#5BC0BE] cursor-pointer"
                    />
                  </div>
                )}
              </div>
            )}

            {musicOverride.mode !== 'template' && (
              <label className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#1C2541] border border-[#3A506B]/75 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#F1F5F9]">
                    Lặp lại nhạc nếu ngắn hơn video
                  </div>
                  <div className="text-[11.5px] text-[#9FB3C8]">
                    Mặc định phát đúng thời lượng nhạc gốc, không tự kéo giãn.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(musicOverride.loop)}
                  onChange={(e) =>
                    onChangeMusic({
                      ...musicOverride,
                      loop: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-[#5BC0BE] cursor-pointer shrink-0"
                />
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
