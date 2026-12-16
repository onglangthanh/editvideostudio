import React, { useRef, useState } from 'react';
import { Activity, AlertCircle, Music, Plus, Sparkles, Upload, Wand2 } from 'lucide-react';
import { analyzeAudioBeats } from '../audio-engine/beatAnalyzer';
import {
  generateBeatMarkersFromBpm,
  snapVideoCutsToBeats,
} from '../template-studio/rhythmEngine';
import { MediaAsset } from '../types/studio';
import {
  BrandAssetItem,
  RhythmConfig,
  RippleBehavior,
  TemplateComponent,
  TimingMode,
} from '../types/template';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { generateId, roundTime } from '../utils/timecode';

interface AudioBeatStudioPanelProps {
  rhythmConfig: RhythmConfig;
  components: TemplateComponent[];
  playheadTime: number;
  totalDuration: number;
  mediaPool: MediaAsset[];
  onChangeRhythm: (next: RhythmConfig) => void;
  onUpdateComponents: (next: TemplateComponent[]) => void;
  onRegisterMediaAsset: (asset: MediaAsset) => void;
  onPersistBrandAudio?: (asset: MediaAsset) => Promise<BrandAssetItem | null>;
}

export const AudioBeatStudioPanel: React.FC<AudioBeatStudioPanelProps> = ({
  rhythmConfig,
  components,
  playheadTime,
  totalDuration,
  mediaPool,
  onChangeRhythm,
  onUpdateComponents,
  onRegisterMediaAsset,
  onPersistBrandAudio,
}) => {
  const audioUploadRef = useRef<HTMLInputElement>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadRole, setUploadRole] = useState<'bgm' | 'intro_sfx' | 'outro_sfx' | 'sfx'>('bgm');

  const audioComps = components.filter((c) => c.kind === 'audio');

  const handleAudioPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setAnalyzing(true);
    try {
      const asset = await createMediaAssetFromFile(file, true);
      if (asset.type !== 'audio') {
        throw new Error('Vui lòng chọn tệp âm thanh MP3, WAV hoặc M4A.');
      }
      onRegisterMediaAsset(asset);
      const savedBrandAsset = onPersistBrandAudio
        ? await onPersistBrandAudio(asset).catch(() => null)
        : null;

      // Run BPM & Beat detection on uploaded audio
      let bpm = rhythmConfig.bpm;
      let beatIntervalSec = rhythmConfig.beatIntervalSec;
      let beatMarkers = rhythmConfig.beatMarkers;
      if (asset.blob) {
        const res = await analyzeAudioBeats(asset.blob);
        bpm = res.bpm;
        beatIntervalSec = res.beatIntervalSec;
        beatMarkers = res.beatMarkers;
        onChangeRhythm({
          ...rhythmConfig,
          bpm,
          beatIntervalSec,
          beatMarkers,
        });
      }

      const startAt =
        uploadRole === 'intro_sfx'
          ? 0
          : uploadRole === 'outro_sfx'
          ? Math.max(0, totalDuration - Math.min(asset.duration, 5))
          : 0;

      const newComp: TemplateComponent = {
        id: generateId('audcomp'),
        kind: 'audio',
        name: file.name.replace(/\.[^.]+$/, ''),
        startTime: roundTime(startAt),
        duration:
          uploadRole === 'bgm'
            ? Math.max(3, totalDuration)
            : Math.min(asset.duration, 10),
        trackId: uploadRole === 'bgm' ? 'track_audio' : 'track_sound',
        layerOrder: 0,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: uploadRole === 'bgm' ? 0.6 : 0.05,
        fadeOut: uploadRole === 'bgm' ? 1.0 : 0.1,
        locked: true,
        replaceable: false,
        permission: 'locked',
        inPoint: 0,
        outPoint: asset.duration,
        brandAssetId: savedBrandAsset?.id,
        audioConfig: {
          mediaId: asset.id,
          brandAssetId: savedBrandAsset?.id,
          useAmbientPreset: false,
          volume: uploadRole === 'bgm' ? 0.45 : 0.85,
          gain: 1,
          muted: false,
          loop: uploadRole === 'bgm',
          duckingEnabled: uploadRole === 'bgm',
          duckingAmount: 0.55,
          audioRole: uploadRole,
          bpm,
          beatMarkers,
        },
      };
      onUpdateComponents([...components, newComp]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể phân tích tệp âm thanh.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyzeExisting = async (comp: TemplateComponent) => {
    const asset = comp.audioConfig?.mediaId
      ? mediaPool.find((m) => m.id === comp.audioConfig?.mediaId)
      : undefined;
    if (!asset?.blob) {
      // Generate beat grid directly from configured BPM if using ambient preset
      const markers = generateBeatMarkersFromBpm(rhythmConfig.bpm, totalDuration);
      onChangeRhythm({
        ...rhythmConfig,
        beatIntervalSec: Number((60 / rhythmConfig.bpm).toFixed(4)),
        beatMarkers: markers,
      });
      return;
    }

    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const res = await analyzeAudioBeats(asset.blob);
      onChangeRhythm({
        ...rhythmConfig,
        bpm: res.bpm,
        beatIntervalSec: res.beatIntervalSec,
        beatMarkers: res.beatMarkers,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi phân tích BPM.');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4 overflow-y-auto h-full text-xs">
      <input
        ref={audioUploadRef}
        type="file"
        accept="audio/*"
        onChange={handleAudioPicked}
        className="hidden"
      />

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Upload Audio & Beat Analysis */}
      <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
        <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
          <Music className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Audio Studio & Nhạc nền</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={uploadRole}
            onChange={(e) =>
              setUploadRole(e.target.value as 'bgm' | 'intro_sfx' | 'outro_sfx' | 'sfx')
            }
            className="min-h-[42px] sm:min-h-[36px] flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
          >
            <option value="bgm">Nhạc nền (BGM · Auto-Ducking)</option>
            <option value="intro_sfx">Intro Audio / SFX</option>
            <option value="outro_sfx">Outro Audio / SFX</option>
            <option value="sfx">Hiệu ứng SFX / Thoại</option>
          </select>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => audioUploadRef.current?.click()}
            className="min-h-[42px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{analyzing ? 'Đang xử lý...' : 'Tải âm thanh'}</span>
          </button>
        </div>

        {audioComps.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {audioComps.map((ac) => (
              <div
                key={ac.id}
                className="px-2.5 py-2 rounded-lg bg-[#14161B] border border-white/8 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#F5F5F7] truncate">
                    {ac.name}
                  </div>
                  <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                    {ac.audioConfig?.audioRole ?? 'bgm'} · Vol{' '}
                    {Math.round((ac.audioConfig?.volume ?? 0.5) * 100)}%
                    {ac.audioConfig?.duckingEnabled ? ' · Ducking' : ''}
                    {ac.audioConfig?.loop ? ' · Loop' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAnalyzeExisting(ac)}
                  className="px-2 py-1 rounded bg-[#1B1E25] hover:bg-[#D4A359]/20 text-[10px] text-[#E8C587] flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Activity className="w-3 h-3" />
                  <span>Đo BPM</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rhythm & Timing Engine */}
      <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-3">
        <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
          <span>Rhythm & Timing Engine</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[10px] text-[#9CA3AF]">Chế độ Timing</span>
            <select
              value={rhythmConfig.timingMode}
              onChange={(e) =>
                onChangeRhythm({
                  ...rhythmConfig,
                  timingMode: e.target.value as TimingMode,
                })
              }
              className="w-full px-2 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
            >
              <option value="fixed">Fixed Timing (Cố định)</option>
              <option value="flexible">Flexible Timing (Linh hoạt)</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] text-[#9CA3AF]">Ripple khi đổi độ dài</span>
            <select
              value={rhythmConfig.rippleBehavior}
              onChange={(e) =>
                onChangeRhythm({
                  ...rhythmConfig,
                  rippleBehavior: e.target.value as RippleBehavior,
                })
              }
              className="w-full px-2 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
            >
              <option value="shift">Shift (Đẩy đoạn sau)</option>
              <option value="keep">Keep (Giữ vị trí)</option>
              <option value="stretch">Stretch (Co giãn bù trừ)</option>
              <option value="disallow">Disallow (Chặn đổi độ dài)</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 items-end">
          <label className="block space-y-1">
            <span className="text-[10px] text-[#9CA3AF]">Nhịp BPM</span>
            <input
              type="number"
              min={40}
              max={220}
              value={rhythmConfig.bpm}
              onChange={(e) => {
                const bpm = Math.max(40, Math.min(220, Number(e.target.value) || 120));
                onChangeRhythm({
                  ...rhythmConfig,
                  bpm,
                  beatIntervalSec: Number((60 / bpm).toFixed(4)),
                });
              }}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 font-mono-tabular text-[#F5F5F7]"
            />
          </label>
          <label className="flex items-center gap-2 pb-2 cursor-pointer text-[11px]">
            <input
              type="checkbox"
              checked={rhythmConfig.beatSyncEnabled}
              onChange={(e) =>
                onChangeRhythm({ ...rhythmConfig, beatSyncEnabled: e.target.checked })
              }
            />
            <span>Bật Snap theo Beat</span>
          </label>
        </div>

        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onChangeRhythm({
                ...rhythmConfig,
                beatMarkers: generateBeatMarkersFromBpm(rhythmConfig.bpm, totalDuration),
              })
            }
            className="min-h-[42px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] cursor-pointer"
          >
            Tạo lưới Beat ({rhythmConfig.bpm} BPM)
          </button>

          <button
            type="button"
            onClick={() => {
              const t = roundTime(playheadTime);
              if (!rhythmConfig.beatMarkers.some((m) => Math.abs(m - t) < 0.08)) {
                onChangeRhythm({
                  ...rhythmConfig,
                  beatMarkers: [...rhythmConfig.beatMarkers, t].sort((a, b) => a - b),
                });
              }
            }}
            className="min-h-[42px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-[#D4A359]" />
            <span>Đánh dấu Beat ({playheadTime.toFixed(1)}s)</span>
          </button>
        </div>

        <button
          type="button"
          disabled={rhythmConfig.beatMarkers.length === 0}
          onClick={() =>
            onUpdateComponents(
              snapVideoCutsToBeats(components, rhythmConfig.beatMarkers)
            )
          }
          className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/40 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>
            Căn tự động điểm cắt theo nhịp Beat ({rhythmConfig.beatMarkers.length} mốc)
          </span>
        </button>
      </div>
    </div>
  );
};
