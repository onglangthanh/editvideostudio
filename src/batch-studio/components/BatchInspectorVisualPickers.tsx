import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Film,
  GripVertical,
  Image as ImageIcon,
  Pause,
  Play,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { renderLutThumbnailDataUrl } from '../../color-engine/lutPresets';
import type {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
} from '../../music-sync/batchRhythmEngine';
import { MiniTitleTemplateCanvas } from '../../template-studio/simple-editor/MiniTitleTemplateCanvas';
import type { MediaAsset } from '../../types/studio';
import type { TitleDesignTemplate } from '../../types/template';
import { LiveUniversalPreviewCanvas } from '../../unified-motion/editor/UnifiedTemplateBrowserModal';
import type { UniversalMotionTemplate } from '../../unified-motion/universalTypes';
import { roundTime } from '../../utils/timecode';
import { mapVideoAspectToMotionPreset } from '../motionOverlayInstance';
import { FOOTAGE_GROUP_LABELS, FootageGroupTag } from '../types';

export const MediaAssetThumb: React.FC<{
  asset?: MediaAsset;
  fallbackLabel?: string;
  kind?: 'video' | 'image' | 'overlay' | 'intro' | 'outro';
  className?: string;
}> = ({ asset, fallbackLabel, kind = 'video', className = 'w-full h-full' }) => {
  const imgSrc =
    asset?.thumbnailUrl || (asset?.type === 'image' ? asset.objectUrl : '');

  if (imgSrc) {
    return (
      <img
        src={imgSrc}
        alt={asset?.name || fallbackLabel || 'Preview'}
        referrerPolicy="no-referrer"
        className={`${className} object-cover`}
      />
    );
  }

  if (asset?.type === 'video' && asset.objectUrl) {
    return (
      <video
        src={`${asset.objectUrl}#t=0.35`}
        preload="metadata"
        muted
        playsInline
        className={`${className} object-cover pointer-events-none`}
      />
    );
  }

  return (
    <div
      className={`${className} bg-gradient-to-br from-[#171C28] via-[#10131C] to-[#080A0F] flex flex-col items-center justify-center gap-1 px-1.5 text-center`}
    >
      {kind === 'overlay' ? (
        <Sparkles className="w-4 h-4 text-[#D4A359]/80 shrink-0" />
      ) : asset?.type === 'image' ? (
        <ImageIcon className="w-4 h-4 text-zinc-400 shrink-0" />
      ) : (
        <Film className="w-4 h-4 text-zinc-400 shrink-0" />
      )}
      {fallbackLabel && (
        <span className="text-[9px] text-zinc-400 line-clamp-2 leading-tight">
          {fallbackLabel}
        </span>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 1. Visual Scene Clip Replacement Grid                                      */
/* -------------------------------------------------------------------------- */

export const VisualSceneReplacementGrid: React.FC<{
  videos: MediaAsset[];
  footageGroupMap: Record<string, FootageGroupTag>;
  requiredDuration: number;
  currentAssetId?: string;
  onPick: (asset: MediaAsset) => void;
}> = ({
  videos,
  footageGroupMap,
  requiredDuration,
  currentAssetId,
  onPick,
}) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter((v) => v.name.toLowerCase().includes(q));
  }, [videos, search]);

  return (
    <div className="space-y-2">
      {videos.length > 6 && (
        <div className="relative">
          <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Lọc nhanh theo tên clip..."
            className="w-full h-7 pl-7 pr-2 rounded-md bg-[#0B0C10] border border-white/[0.1] text-[11px] text-zinc-100 focus:outline-none focus:border-[#D4A359]"
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-5 text-center text-[11px] text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
          Không có clip nào trong nhóm này. Hãy dùng "Từ máy" hoặc "Drive".
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-0.5">
          {filtered.map((vid) => {
            const isCurrent = vid.id === currentAssetId;
            const dur = vid.duration || 0;
            const isShort = vid.type === 'video' && dur < requiredDuration - 0.08;
            const grp = footageGroupMap[vid.id];
            const cleanName = vid.name.replace(/\.[^/.]+$/, '');
            return (
              <button
                key={vid.id}
                type="button"
                title={vid.name}
                onClick={() => onPick(vid)}
                className={`group rounded-lg overflow-hidden border text-left cursor-pointer transition-colors flex flex-col bg-[#0B0C10] ${
                  isCurrent
                    ? 'border-[#D4A359] ring-1 ring-[#D4A359]/45'
                    : 'border-white/[0.08] hover:border-[#D4A359]/60 hover:bg-[#141824]'
                }`}
              >
                <div className="relative aspect-video w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06]">
                  <MediaAssetThumb asset={vid} kind="video" />
                  <div className="absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-black/85 via-black/35 to-transparent pointer-events-none" />
                  <span
                    className={`absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 font-mono tabular-nums text-[9.5px] font-semibold leading-none ${
                      isShort ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                  >
                    {dur.toFixed(1)}s
                  </span>
                  {isCurrent && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D4A359] text-black flex items-center justify-center">
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className="px-2 py-1.5 min-w-0 space-y-0.5">
                  <div className="text-[11px] font-medium text-zinc-100 group-hover:text-[#F5DFB0] truncate">
                    {cleanName}
                  </div>
                  <div className="text-[9.5px] text-zinc-400 truncate">
                    {grp && grp !== 'untagged' ? FOOTAGE_GROUP_LABELS[grp] : 'Clip nguồn'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Visual Intro / Outro Media Grid                                         */
/* -------------------------------------------------------------------------- */

export const VisualIntroOutroMediaGrid: React.FC<{
  options: BatchIntroOutroOption[];
  selectedChoiceId: string;
  kind: 'intro' | 'outro';
  onSelect: (opt: BatchIntroOutroOption) => void;
}> = ({ options, selectedChoiceId, kind, onSelect }) => {
  if (options.length === 0) {
    return (
      <div className="py-4 text-center text-[11px] text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
        Chưa có {kind === 'intro' ? 'Intro' : 'Outro'} trong kho. Hãy bấm Upload hoặc Drive.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-0.5">
      {options.map((opt) => {
        const active = opt.choiceId === selectedChoiceId;
        const cleanLabel = opt.label.replace(/\.[^/.]+$/, '');
        return (
          <button
            key={opt.choiceId}
            type="button"
            title={opt.label}
            onClick={() => onSelect(opt)}
            className={`group rounded-lg overflow-hidden border text-left cursor-pointer transition-colors flex flex-col bg-[#12151F] ${
              active
                ? 'border-[#D4A359] ring-1 ring-[#D4A359]/45'
                : 'border-white/[0.08] hover:border-[#D4A359]/55 hover:bg-[#171B28]'
            }`}
          >
            <div className="relative aspect-video w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06]">
              {!opt.mediaAsset && opt.preset ? (
                <div
                  className="w-full h-full flex flex-col items-center justify-center p-2 text-center"
                  style={{
                    backgroundColor: opt.preset.backgroundColor || '#111520',
                  }}
                >
                  <div
                    className="text-[10px] font-bold leading-tight line-clamp-2"
                    style={{ color: opt.preset.accentColor || '#E4B872' }}
                  >
                    {opt.preset.headline || opt.preset.name}
                  </div>
                  {opt.preset.subtitle && (
                    <div className="text-[8.5px] text-zinc-300/90 line-clamp-1 mt-0.5">
                      {opt.preset.subtitle}
                    </div>
                  )}
                </div>
              ) : (
                <MediaAssetThumb
                  asset={opt.mediaAsset}
                  fallbackLabel={opt.preset?.headline || opt.preset?.name || cleanLabel}
                  kind={kind}
                />
              )}
              <div className="absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />
              <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 font-mono tabular-nums text-[9.5px] text-zinc-100 leading-none">
                {opt.duration.toFixed(1)}s
              </span>
              {active && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D4A359] text-black flex items-center justify-center">
                  <Check className="w-2.5 h-2.5" strokeWidth={3} />
                </span>
              )}
            </div>
            <div className="px-2 py-1.5 min-w-0">
              <div className="text-[10.5px] font-medium text-zinc-100 group-hover:text-[#F5DFB0] truncate">
                {cleanLabel}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Visual Static Title & Universal Motion Template Grid                    */
/* -------------------------------------------------------------------------- */

export const VisualTitleTemplateGrid: React.FC<{
  mode: 'title' | 'universal';
  titleTemplates?: TitleDesignTemplate[];
  universalTemplates?: UniversalMotionTemplate[];
  selectedId: string;
  videoAspectRatio: '9:16' | '16:9' | '4:5' | '1:1';
  lineTextsOverride?: string[];
  onSelectTitle?: (tpl: TitleDesignTemplate) => void;
  onSelectUniversal?: (tpl: UniversalMotionTemplate) => void;
}> = ({
  mode,
  titleTemplates = [],
  universalTemplates = [],
  selectedId,
  videoAspectRatio,
  lineTextsOverride,
  onSelectTitle,
  onSelectUniversal,
}) => {
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();

  const filteredStatic = useMemo(
    () =>
      titleTemplates.filter(
        (t) => !q || t.name.toLowerCase().includes(q)
      ),
    [titleTemplates, q]
  );

  const filteredUniversal = useMemo(
    () =>
      universalTemplates.filter(
        (t) => !q || t.metadata.name.toLowerCase().includes(q)
      ),
    [universalTemplates, q]
  );

  const totalCount =
    mode === 'title' ? titleTemplates.length : universalTemplates.length;

  return (
    <div className="space-y-2">
      {totalCount > 6 && (
        <div className="relative">
          <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mẫu theo tên..."
            className="w-full h-7 pl-7 pr-2 rounded-md bg-[#12151E] border border-white/[0.1] text-[11px] text-zinc-100 focus:outline-none focus:border-[#D4A359]"
          />
        </div>
      )}

      {mode === 'title' ? (
        filteredStatic.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
            Chưa có mẫu Title phù hợp.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-0.5">
            {filteredStatic.map((tpl) => {
              const active = tpl.id === selectedId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  title={tpl.name}
                  onClick={() => onSelectTitle?.(tpl)}
                  className={`group rounded-lg overflow-hidden border text-left cursor-pointer transition-colors flex flex-col bg-[#12151F] ${
                    active
                      ? 'border-[#D4A359] ring-1 ring-[#D4A359]/45'
                      : 'border-white/[0.08] hover:border-[#D4A359]/55 hover:bg-[#171B28]'
                  }`}
                >
                  <div className="relative w-full aspect-video bg-[#07080B] overflow-hidden border-b border-white/[0.06] flex items-center justify-center p-1">
                    <MiniTitleTemplateCanvas
                      tpl={tpl}
                      lineTextsOverride={
                        lineTextsOverride && lineTextsOverride.length > 0
                          ? lineTextsOverride
                          : undefined
                      }
                      heightClass="h-full"
                    />
                    {active && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D4A359] text-black flex items-center justify-center">
                        <Check className="w-2.5 h-2.5" strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <div className="px-2 py-1.5 min-w-0">
                    <div className="text-[10.5px] font-medium text-zinc-100 group-hover:text-[#F5DFB0] truncate">
                      {tpl.name}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : filteredUniversal.length === 0 ? (
        <div className="py-4 text-center text-[11px] text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
          Chưa có mẫu Motion phù hợp trong kho.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-0.5">
          {filteredUniversal.map((uTpl) => {
            const active = uTpl.metadata.id === selectedId;
            const shortName = uTpl.metadata.name
              .replace(/\s*\((Title|Motion Graphic|Motion Title|Overlay)\)\s*$/i, '')
              .trim();
            return (
              <button
                key={uTpl.metadata.id}
                type="button"
                title={uTpl.metadata.name}
                onClick={() => onSelectUniversal?.(uTpl)}
                className={`group rounded-lg overflow-hidden border text-left cursor-pointer transition-colors flex flex-col bg-[#12151F] ${
                  active
                    ? 'border-[#D4A359] ring-1 ring-[#D4A359]/45'
                    : 'border-white/[0.08] hover:border-[#D4A359]/55 hover:bg-[#171B28]'
                }`}
              >
                <div className="relative aspect-video w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06]">
                  <LiveUniversalPreviewCanvas
                    template={uTpl}
                    aspectRatio={mapVideoAspectToMotionPreset(videoAspectRatio)}
                  />
                  <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 font-mono tabular-nums text-[9.5px] text-zinc-100 leading-none">
                    {uTpl.composition.durationSec.toFixed(1)}s
                  </span>
                  {active && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D4A359] text-black flex items-center justify-center">
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className="px-2 py-1.5 min-w-0">
                  <div className="text-[10.5px] font-medium text-zinc-100 group-hover:text-[#F5DFB0] truncate">
                    {shortName}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Visual Color Grading LUT Grid (Live Graded Thumbnails)                  */
/* -------------------------------------------------------------------------- */

export const VisualLutGrid: React.FC<{
  lutPool: BatchLutOption[];
  selectedChoiceId: string;
  intensity: number;
  sampleThumbUrl?: string;
  onSelect: (opt: BatchLutOption) => void;
}> = ({ lutPool, selectedChoiceId, intensity, sampleThumbUrl, onSelect }) => {
  const [sampleImage, setSampleImage] = useState<HTMLImageElement | null>(null);

  const effectiveThumbUrl = useMemo(() => {
    if (!sampleThumbUrl) return undefined;
    if (sampleThumbUrl.startsWith('data:image/svg')) return undefined;
    return sampleThumbUrl;
  }, [sampleThumbUrl]);

  useEffect(() => {
    if (!effectiveThumbUrl) {
      setSampleImage(null);
      return;
    }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (alive) setSampleImage(img);
    };
    img.onerror = () => {
      if (alive) setSampleImage(null);
    };
    img.src = effectiveThumbUrl;
    return () => {
      alive = false;
    };
  }, [effectiveThumbUrl]);

  if (lutPool.length === 0) {
    return (
      <div className="py-4 text-center text-[11px] text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
        Chưa có LUT màu nào. Hãy tải tệp .cube hoặc lấy từ Drive.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-0.5">
      {lutPool.map((opt) => {
        const active = opt.choiceId === selectedChoiceId;
        const previewDataUrl = renderLutThumbnailDataUrl(
          opt.lut,
          effectiveThumbUrl,
          sampleImage,
          active ? intensity : 0.9,
          { width: 280, height: 168 }
        );
        return (
          <button
            key={opt.choiceId}
            type="button"
            title={opt.label}
            onClick={() => onSelect(opt)}
            className={`group rounded-lg overflow-hidden border text-left cursor-pointer transition-colors flex flex-col bg-[#12151F] ${
              active
                ? 'border-[#D4A359] ring-1 ring-[#D4A359]/45'
                : 'border-white/[0.08] hover:border-[#D4A359]/55 hover:bg-[#171B28]'
            }`}
          >
            <div className="relative aspect-[16/10] w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06]">
              {previewDataUrl ? (
                <img
                  src={previewDataUrl}
                  alt={opt.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#232838] to-[#0B0C10]" />
              )}
              {active && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D4A359] text-black flex items-center justify-center">
                  <Check className="w-2.5 h-2.5" strokeWidth={3} />
                </span>
              )}
            </div>
            <div className="px-2 py-1.5 min-w-0">
              <div className="text-[10.5px] font-medium text-zinc-100 group-hover:text-[#F5DFB0] truncate">
                {opt.label}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Visual Audio Track Picker (with 1-Click Audition Preview)               */
/* -------------------------------------------------------------------------- */

export interface AudioPickerItem {
  id: string;
  label: string;
  durationSec: number;
  subtitle?: string;
  previewUrl?: string;
}

export const VisualAudioTrackList: React.FC<{
  items: AudioPickerItem[];
  selectedId: string;
  emptyText: string;
  accent?: 'teal' | 'amber';
  onSelect: (id: string) => void;
}> = ({ items, selectedId, emptyText, accent = 'amber', onSelect }) => {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const togglePlay = (e: React.MouseEvent, item: AudioPickerItem) => {
    e.stopPropagation();
    if (!item.previewUrl) return;
    if (playingId === item.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(item.previewUrl);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => setPlayingId(null);
    audioRef.current = audio;
    void audio.play().catch(() => setPlayingId(null));
    setPlayingId(item.id);
  };

  if (items.length === 0) {
    return (
      <div className="py-4 text-center text-[11px] text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
      {items.map((item) => {
        const active = item.id === selectedId;
        const isPlaying = playingId === item.id;
        const cleanTitle = item.label.replace(/\.[^/.]+$/, '');
        return (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(item.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(item.id);
              }
            }}
            className={`group p-2 rounded-lg border flex items-center gap-2 text-left cursor-pointer transition-colors ${
              active
                ? 'bg-[#171B26] border-[#D4A359]'
                : 'bg-[#12151E] border-white/[0.08] hover:border-[#D4A359]/50 hover:bg-[#171B26]/80'
            }`}
          >
            <button
              type="button"
              disabled={!item.previewUrl}
              onClick={(e) => togglePlay(e, item)}
              title={item.previewUrl ? (isPlaying ? 'Dừng nghe thử' : 'Nghe thử') : 'Không có file nghe thử'}
              className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                isPlaying
                  ? 'bg-[#D4A359] border-[#D4A359] text-black'
                  : accent === 'teal'
                  ? 'bg-teal-500/12 border-teal-400/30 text-teal-300 group-hover:bg-teal-500/20'
                  : 'bg-amber-500/12 border-amber-400/30 text-amber-300 group-hover:bg-amber-500/20'
              }`}
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : item.previewUrl ? (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              ) : (
                <AudioLines className="w-3.5 h-3.5" />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-zinc-100 truncate">
                {cleanTitle}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono tabular-nums">
                <span>{item.durationSec.toFixed(1)}s</span>
                {item.subtitle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate font-sans">{item.subtitle}</span>
                  </>
                )}
              </div>
            </div>

            {active && (
              <span className="w-4 h-4 rounded-full bg-[#D4A359] text-black flex items-center justify-center shrink-0">
                <Check className="w-2.5 h-2.5" strokeWidth={3} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};

export function mapMusicPoolToPickerItems(musicPool: BatchMusicOption[]): AudioPickerItem[] {
  return musicPool.map((m) => ({
    id: m.choiceId,
    label: m.label,
    durationSec: m.mediaAsset.duration || 0,
    subtitle:
      m.sourceType === 'drive_media'
        ? 'Drive'
        : m.sourceType === 'brand_asset'
        ? 'Thư viện'
        : 'Dự án',
    previewUrl: m.mediaAsset.objectUrl,
  }));
}

export function mapVoiceAssetsToPickerItems(audioAssets: MediaAsset[]): AudioPickerItem[] {
  return audioAssets.map((a) => ({
    id: a.id,
    label: a.name,
    durationSec: a.duration || 0,
    subtitle: 'Âm thanh dự án',
    previewUrl: a.objectUrl,
  }));
}

export const AudioInlineBadge: React.FC<{ label?: string }> = ({ label }) => (
  <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-300 truncate">
    <Volume2 className="w-3 h-3 text-[#E4B872] shrink-0" />
    <span className="truncate">{label || 'Chưa chọn tệp âm thanh'}</span>
  </span>
);

/* -------------------------------------------------------------------------- */
/* 6. Floating Interactive Timeline Placement Bar (Title & Overlay Staging)   */
/* -------------------------------------------------------------------------- */

export type PlacementAnchorMode = 'after_intro' | 'before_outro' | 'absolute';
export type TitlePlacementTargetMode = 'replace_primary' | 'add_extra';

export interface FloatingPlacementResult {
  startTime: number;
  durationSec: number;
  anchorMode: PlacementAnchorMode;
  offsetSec: number;
  targetMode: TitlePlacementTargetMode;
}

export interface FloatingPlacementSceneSegment {
  sceneId: string;
  label: string;
  start: number;
  end: number;
  duration: number;
}

export const FloatingTimelinePlacementBar: React.FC<{
  kind: 'title' | 'overlay';
  itemLabel: string;
  typeTag: string;
  previewNode?: React.ReactNode;
  introDuration: number;
  bodyDuration: number;
  outroDuration: number;
  totalDuration: number;
  sceneSegments: FloatingPlacementSceneSegment[];
  initialStartSec: number;
  initialDurationSec: number;
  initialAnchorMode?: PlacementAnchorMode;
  allowBeforeOutro?: boolean;
  allowTargetSwitch?: boolean;
  initialTargetMode?: TitlePlacementTargetMode;
  onLivePreviewTime?: (timeSec: number) => void;
  onCancel: () => void;
  onAccept: (result: FloatingPlacementResult) => void;
}> = ({
  kind,
  itemLabel,
  typeTag,
  previewNode,
  introDuration,
  bodyDuration,
  outroDuration,
  totalDuration,
  sceneSegments,
  initialStartSec,
  initialDurationSec,
  initialAnchorMode = 'after_intro',
  allowBeforeOutro = true,
  allowTargetSwitch = false,
  initialTargetMode = 'replace_primary',
  onLivePreviewTime,
  onCancel,
  onAccept,
}) => {
  const safeTotal = Math.max(1, totalDuration);
  const bodyEnd = roundTime(introDuration + bodyDuration);
  const clampedInitDur = roundTime(
    Math.max(0.4, Math.min(safeTotal, initialDurationSec || 3))
  );
  const clampedInitStart = roundTime(
    Math.max(0, Math.min(Math.max(0, safeTotal - clampedInitDur), initialStartSec))
  );

  const [startSec, setStartSec] = useState<number>(clampedInitStart);
  const [durationSec, setDurationSec] = useState<number>(clampedInitDur);
  const [anchorMode, setAnchorMode] = useState<PlacementAnchorMode>(() => {
    if (
      initialAnchorMode === 'after_intro' &&
      clampedInitStart < introDuration - 0.02
    ) {
      return 'absolute';
    }
    return initialAnchorMode;
  });
  const [targetMode, setTargetMode] =
    useState<TitlePlacementTargetMode>(initialTargetMode);

  const trackRef = useRef<HTMLDivElement | null>(null);

  const canUseBeforeOutro =
    allowBeforeOutro && (kind === 'overlay' || targetMode === 'add_extra');

  useEffect(() => {
    if (!canUseBeforeOutro && anchorMode === 'before_outro') {
      setAnchorMode(
        startSec >= introDuration - 0.02 ? 'after_intro' : 'absolute'
      );
    }
  }, [canUseBeforeOutro, anchorMode, introDuration, startSec]);

  useEffect(() => {
    onLivePreviewTime?.(roundTime(startSec + Math.min(0.2, durationSec * 0.15)));
  }, []);

  const computedOffsetSec = useMemo(() => {
    if (anchorMode === 'after_intro') {
      return roundTime(Math.max(0, startSec - introDuration));
    }
    if (anchorMode === 'before_outro') {
      return roundTime(Math.max(0, bodyEnd - startSec));
    }
    return roundTime(startSec);
  }, [anchorMode, bodyEnd, introDuration, startSec]);

  const handleAccept = () => {
    const finalAnchor: PlacementAnchorMode =
      anchorMode === 'before_outro' && !canUseBeforeOutro
        ? startSec >= introDuration - 0.02
          ? 'after_intro'
          : 'absolute'
        : anchorMode;
    const finalOffset =
      finalAnchor === 'after_intro'
        ? roundTime(Math.max(0, startSec - introDuration))
        : finalAnchor === 'before_outro'
        ? roundTime(Math.max(0, bodyEnd - startSec))
        : roundTime(startSec);

    onAccept({
      startTime: roundTime(startSec),
      durationSec: roundTime(durationSec),
      anchorMode: finalAnchor,
      offsetSec: finalOffset,
      targetMode,
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          handleAccept();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const autoSyncAnchorOnMove = (nextStart: number) => {
    if (nextStart < introDuration - 0.02) {
      setAnchorMode('absolute');
    } else if (
      anchorMode === 'before_outro' &&
      canUseBeforeOutro &&
      nextStart <= bodyEnd + 0.02
    ) {
      setAnchorMode('before_outro');
    } else if (anchorMode === 'absolute' && introDuration <= 0.01) {
      // keep explicit absolute if user chose absolute when no intro
    } else if (nextStart >= introDuration - 0.02 && anchorMode !== 'before_outro') {
      setAnchorMode('after_intro');
    }
  };

  const beginBlockDrag = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;

    const origStartX = e.clientX;
    const origStart = startSec;
    const origDur = durationSec;
    let rafId = 0;
    let latestClientX = e.clientX;

    const applyMove = (clientX: number) => {
      const dxSec = ((clientX - origStartX) / rect.width) * safeTotal;
      if (mode === 'move') {
        const maxStart = Math.max(0, safeTotal - origDur);
        const nextStart = roundTime(
          Math.max(0, Math.min(maxStart, origStart + dxSec))
        );
        setStartSec(nextStart);
        autoSyncAnchorOnMove(nextStart);
        onLivePreviewTime?.(
          roundTime(nextStart + Math.min(0.2, origDur * 0.15))
        );
      } else if (mode === 'trim_end') {
        const maxDur = Math.max(0.4, safeTotal - origStart);
        const nextDur = roundTime(Math.max(0.4, Math.min(maxDur, origDur + dxSec)));
        setDurationSec(nextDur);
      } else {
        const maxShift = origDur - 0.4;
        const clampedDx = Math.max(-origStart, Math.min(maxShift, dxSec));
        const nextStart = roundTime(origStart + clampedDx);
        const nextDur = roundTime(origDur - clampedDx);
        setStartSec(nextStart);
        setDurationSec(nextDur);
        autoSyncAnchorOnMove(nextStart);
        onLivePreviewTime?.(
          roundTime(nextStart + Math.min(0.2, nextDur * 0.15))
        );
      }
    };

    const onMove = (ev: PointerEvent) => {
      latestClientX = ev.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        applyMove(latestClientX);
      });
    };

    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        applyMove(latestClientX);
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;

    const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const clickTime = clickRatio * safeTotal;
    const maxStart = Math.max(0, safeTotal - durationSec);
    const snappedStart = roundTime(
      Math.max(0, Math.min(maxStart, clickTime - durationSec * 0.5))
    );
    setStartSec(snappedStart);
    autoSyncAnchorOnMove(snappedStart);
    onLivePreviewTime?.(
      roundTime(snappedStart + Math.min(0.2, durationSec * 0.15))
    );

    const anchorX = e.clientX;
    let rafId = 0;
    let latestClientX = e.clientX;

    const applyMove = (clientX: number) => {
      const dxSec = ((clientX - anchorX) / rect.width) * safeTotal;
      const nextStart = roundTime(
        Math.max(0, Math.min(maxStart, snappedStart + dxSec))
      );
      setStartSec(nextStart);
      autoSyncAnchorOnMove(nextStart);
      onLivePreviewTime?.(
        roundTime(nextStart + Math.min(0.2, durationSec * 0.15))
      );
    };

    const onMove = (ev: PointerEvent) => {
      latestClientX = ev.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        applyMove(latestClientX);
      });
    };
    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        applyMove(latestClientX);
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const isTitle = kind === 'title';
  const pct = (sec: number) => `${Math.max(0, Math.min(100, (sec / safeTotal) * 100))}%`;
  const endSec = roundTime(Math.min(safeTotal, startSec + durationSec));

  return (
    <div
      className="absolute inset-0 z-30 bg-black/72 backdrop-blur-[2px] flex items-center justify-center p-2"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="relative z-10 w-full max-w-[548px] max-h-full rounded-xl bg-[#12151F] border border-[#D4A359]/50 shadow-2xl overflow-y-auto flex flex-col">
        {/* Header: Selected Template Preview + Name + Close */}
        <div className="px-3 py-2 bg-[#171B27] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {previewNode && (
              <div className="relative w-14 h-8 rounded-md overflow-hidden bg-[#07080B] border border-white/[0.12] shrink-0 flex items-center justify-center">
                {previewNode}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400">
                <span
                  className={`font-semibold ${
                    isTitle ? 'text-[#E4B872]' : 'text-purple-300'
                  }`}
                >
                  {typeTag}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">Kéo chọn vị trí đặt trên video</span>
              </div>
              <div className="text-[12px] font-semibold text-zinc-100 truncate">
                {itemLabel}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            title="Hủy (Esc)"
            className="w-6 h-6 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Optional Replace vs Add mode switch for Title when primary Title already enabled */}
        {isTitle && allowTargetSwitch && (
          <div className="px-3 pt-1.5 flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-zinc-400">Áp dụng cho:</span>
            <div className="inline-flex rounded-md bg-[#0B0C10] border border-white/[0.08] p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => setTargetMode('replace_primary')}
                className={`h-5.5 px-2 rounded text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  targetMode === 'replace_primary'
                    ? 'bg-[#D4A359] text-black font-semibold'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Thay Title chính (T1)
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('add_extra')}
                className={`h-5.5 px-2 rounded text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  targetMode === 'add_extra'
                    ? 'bg-[#D4A359] text-black font-semibold'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Thêm đoạn Title mới (T2+)
              </button>
            </div>
          </div>
        )}

        {/* Body: Proportional Video Bar + Adjacent Accept Actions */}
        <div className="p-2.5 space-y-2">
          {/* Segment legend bar */}
          <div className="flex items-center justify-between text-[10px] text-zinc-400 gap-2">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              {introDuration > 0 && (
                <span className="text-sky-300 font-medium whitespace-nowrap">
                  Intro {introDuration.toFixed(1)}s
                </span>
              )}
              {introDuration > 0 && <span aria-hidden="true">·</span>}
              <span className="text-zinc-200 font-medium whitespace-nowrap">
                Video chính ({sceneSegments.length} cảnh · {bodyDuration.toFixed(1)}s)
              </span>
              {outroDuration > 0 && <span aria-hidden="true">·</span>}
              {outroDuration > 0 && (
                <span className="text-indigo-300 font-medium whitespace-nowrap">
                  Outro {outroDuration.toFixed(1)}s
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums text-zinc-300 shrink-0">
              Tổng {safeTotal.toFixed(1)}s
            </span>
          </div>

          {/* Interactive Track Bar + Adjacent Accept / Cancel Bar */}
          <div className="space-y-1.5">
            <div
              ref={trackRef}
              onPointerDown={handleTrackPointerDown}
              title="Nhấp hoặc kéo ngang thanh để đặt đúng thời điểm trên video"
              className="relative h-12 rounded-lg bg-[#080A0F] border border-white/[0.12] overflow-hidden select-none touch-none cursor-pointer"
            >
              {/* Intro region */}
              {introDuration > 0 && (
                <div
                  style={{ left: '0%', width: pct(introDuration) }}
                  className="absolute top-0 bottom-0 bg-sky-500/12 border-r border-sky-400/40 pointer-events-none flex items-end px-1 pb-0.5"
                >
                  <span className="text-[8.5px] text-sky-300/80 font-mono truncate">
                    Intro
                  </span>
                </div>
              )}

              {/* Main body scene markers */}
              {sceneSegments.map((seg, idx) => (
                <div
                  key={seg.sceneId}
                  style={{
                    left: pct(seg.start),
                    width: pct(seg.duration),
                  }}
                  className={`absolute top-0 bottom-0 border-r border-white/[0.08] pointer-events-none flex items-end px-1 pb-0.5 ${
                    idx % 2 === 0 ? 'bg-white/[0.015]' : 'bg-transparent'
                  }`}
                >
                  {seg.duration / safeTotal >= 0.08 && (
                    <span className="text-[8.5px] text-zinc-500 font-mono tabular-nums truncate">
                      #{idx + 1}
                    </span>
                  )}
                </div>
              ))}

              {/* Outro region */}
              {outroDuration > 0 && (
                <div
                  style={{ left: pct(bodyEnd), width: pct(outroDuration) }}
                  className="absolute top-0 bottom-0 bg-indigo-500/12 border-l border-indigo-400/40 pointer-events-none flex items-end px-1 pb-0.5"
                >
                  <span className="text-[8.5px] text-indigo-300/80 font-mono truncate">
                    Outro
                  </span>
                </div>
              )}

              {/* Draggable Item Block */}
              <div
                onPointerDown={(e) => beginBlockDrag(e, 'move')}
                style={{
                  left: pct(startSec),
                  width: `max(24px, ${pct(durationSec)})`,
                }}
                className={`group absolute top-1.5 bottom-2.5 rounded-md border flex items-center gap-1 px-2 cursor-grab active:cursor-grabbing shadow-md transition-colors ${
                  isTitle
                    ? 'bg-[#D4A359]/35 border-[#E4B872] text-white ring-1 ring-[#E4B872]/50'
                    : 'bg-purple-500/40 border-purple-300 text-white ring-1 ring-purple-300/50'
                }`}
              >
                {/* Left duration trim handle */}
                <div
                  onPointerDown={(e) => beginBlockDrag(e, 'trim_start')}
                  onClick={(e) => e.stopPropagation()}
                  title="Kéo mép trái để chỉnh điểm bắt đầu"
                  className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-l"
                />
                <GripVertical className="w-3 h-3 opacity-80 shrink-0" />
                <span className="text-[10.5px] font-semibold truncate">
                  {itemLabel}
                </span>
                <span className="ml-auto font-mono tabular-nums text-[9.5px] opacity-90 shrink-0">
                  {durationSec.toFixed(1)}s
                </span>
                {/* Right duration trim handle */}
                <div
                  onPointerDown={(e) => beginBlockDrag(e, 'trim_end')}
                  onClick={(e) => e.stopPropagation()}
                  title="Kéo mép phải để chỉnh độ dài"
                  className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-r"
                />
              </div>
            </div>

            {/* Primary Accept & Live Timecode strip right beside the track slider */}
            <div className="px-2 py-1.5 rounded-lg bg-[#171B27] border border-[#D4A359]/30 flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono tabular-nums text-[11px] text-zinc-100 flex items-center gap-1.5">
                <span className="text-zinc-400 font-sans text-[10.5px]">Vị trí:</span>
                <span className="font-semibold text-[#F5DFB0]">
                  {startSec.toFixed(1)}s → {endSec.toFixed(1)}s
                </span>
                <span className="text-zinc-400">({durationSec.toFixed(1)}s)</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={onCancel}
                  className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-zinc-200 text-[11px] font-medium cursor-pointer whitespace-nowrap"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleAccept}
                  className="h-7 px-3.5 rounded-md bg-[#D4A359] hover:bg-[#E4B872] text-black text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                  <span>Accept & Đặt</span>
                </button>
              </div>
            </div>
          </div>

          {/* Anchor Mode */}
          <div className="p-2 rounded-lg bg-[#0B0C10] border border-white/[0.08] space-y-1 text-[10.5px]">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-zinc-400 mr-0.5">Neo vị trí:</span>
              <button
                type="button"
                onClick={() => {
                  const nextS = Math.max(introDuration, startSec);
                  setStartSec(roundTime(nextS));
                  setAnchorMode('after_intro');
                }}
                className={`h-5.5 px-2 rounded border text-[10px] cursor-pointer whitespace-nowrap ${
                  anchorMode === 'after_intro'
                    ? 'bg-[#D4A359]/22 border-[#D4A359]/60 text-[#F5DFB0] font-semibold'
                    : 'bg-[#141720] border-white/[0.08] text-zinc-300 hover:bg-white/[0.06]'
                }`}
              >
                Sau Intro
              </button>
              {canUseBeforeOutro && (
                <button
                  type="button"
                  onClick={() => setAnchorMode('before_outro')}
                  className={`h-5.5 px-2 rounded border text-[10px] cursor-pointer whitespace-nowrap ${
                    anchorMode === 'before_outro'
                      ? 'bg-purple-500/25 border-purple-400/60 text-purple-200 font-semibold'
                      : 'bg-[#141720] border-white/[0.08] text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  Trước Outro
                </button>
              )}
              <button
                type="button"
                onClick={() => setAnchorMode('absolute')}
                className={`h-5.5 px-2 rounded border text-[10px] cursor-pointer whitespace-nowrap ${
                  anchorMode === 'absolute'
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-semibold'
                    : 'bg-[#141720] border-white/[0.08] text-zinc-300 hover:bg-white/[0.06]'
                }`}
              >
                Cố định giây
              </button>
            </div>

            <div className="text-[10px] text-zinc-400 leading-snug">
              {anchorMode === 'after_intro' ? (
                <span>
                  Tự neo sau Intro{' '}
                  <strong className="text-[#E4B872] font-mono tabular-nums">
                    +{computedOffsetSec.toFixed(1)}s
                  </strong>{' '}
                  — giữ đúng vị trí khi đổi độ dài Intro/Outro.
                </span>
              ) : anchorMode === 'before_outro' ? (
                <span>
                  Tự neo cách cuối phần thân{' '}
                  <strong className="text-purple-300 font-mono tabular-nums">
                    -{computedOffsetSec.toFixed(1)}s
                  </strong>{' '}
                  trước Outro.
                </span>
              ) : (
                <span>
                  Đặt cố định tại giây{' '}
                  <strong className="text-sky-300 font-mono tabular-nums">
                    {startSec.toFixed(1)}s
                  </strong>{' '}
                  tính từ đầu toàn video.
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
