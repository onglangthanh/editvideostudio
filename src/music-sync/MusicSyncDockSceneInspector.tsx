import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Gauge,
  Music,
  RefreshCw,
  Repeat,
  Shuffle,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MusicSyncTimelineStrip } from './MusicSyncTimelineStrip';
import {
  GeneratedMusicSyncSequence,
  MusicAnalysisResult,
} from './types';
import { MediaAsset } from '../types/studio';
import { SourceVideoAnalysis as SyncSourceVideoAnalysis } from './types';

interface MusicSyncDockSceneInspectorProps {
  sequence: GeneratedMusicSyncSequence | null;
  activeMusicAnalysis: MusicAnalysisResult | null;
  selectedMusicAsset?: MediaAsset;
  mediaMap: Map<string, MediaAsset>;
  videoAssets: MediaAsset[];
  videoAnalyses: Record<string, SyncSourceVideoAnalysis>;
  playheadTime: number;
  activeSceneId: string | null;
  selectedForRegenIds: Set<string>;
  usedSourceIdsSet: Set<string>;
  hasManualEdits: boolean;
  confirmRegenAllOpen: boolean;
  onSetConfirmRegenAllOpen: (open: boolean) => void;
  onRunQuickRegenerate: (
    action: 'regenerate_all' | 'regenerate_scene' | 'regenerate_selected' | 'shuffle',
    targetSceneId?: string
  ) => void;
  onSeek: (t: number) => void;
  onSelectScene: (sceneId: string) => void;
  onToggleSceneForRegen: (sceneId: string) => void;
  onChangeSceneSpeed: (sceneId: string, speed: number) => void;
  onChangeSceneSourceIn: (sceneId: string, sourceIn: number) => void;
  onSwapSceneVideo: (sceneId: string, newAssetId: string) => void;
  onToggleSceneMute: (sceneId: string) => void;
}

export const MusicSyncDockSceneInspector: React.FC<MusicSyncDockSceneInspectorProps> = ({
  sequence,
  activeMusicAnalysis,
  selectedMusicAsset,
  mediaMap,
  videoAssets,
  videoAnalyses,
  playheadTime,
  activeSceneId,
  selectedForRegenIds,
  usedSourceIdsSet,
  hasManualEdits,
  confirmRegenAllOpen,
  onSetConfirmRegenAllOpen,
  onRunQuickRegenerate,
  onSeek,
  onSelectScene,
  onToggleSceneForRegen,
  onChangeSceneSpeed,
  onChangeSceneSourceIn,
  onSwapSceneVideo,
  onToggleSceneMute,
}) => {
  if (!sequence) {
    return (
      <div className="p-6 text-center text-xs text-[#9CA3AF] space-y-1.5">
        <Music className="w-6 h-6 text-[#D4A359]/60 mx-auto" />
        <div className="font-medium text-white">Chưa có phân cảnh nhịp nhạc</div>
        <p className="text-[11px]">
          Chọn nhạc/video ở cột bên phải và nhấn &ldquo;Tạo Preview&rdquo; để xem biểu đồ Beat &amp; chỉnh từng phân cảnh.
        </p>
      </div>
    );
  }

  const activeScene =
    sequence.scenes.find((s) => s.sceneId === activeSceneId) ??
    sequence.scenes[0] ??
    null;
  const activeSceneAsset = activeScene
    ? mediaMap.get(activeScene.sourceAssetId)
    : undefined;

  const activeSpeed = activeScene
    ? Math.max(0.25, Math.min(2.5, activeScene.speed ?? 1))
    : 1;
  const activeNeededSpan = activeScene
    ? Number((activeScene.duration * activeSpeed).toFixed(3))
    : 0;
  const speedLabel =
    activeSpeed < 0.98
      ? 'Slow Motion'
      : activeSpeed > 1.02
      ? 'Tăng tốc'
      : 'Bình thường';

  return (
    <div className="p-2.5 space-y-2.5 overflow-y-auto h-full bg-[#0B0C0E] text-xs">
      {/* Compact Regeneration Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#13161C] border border-white/[0.08]">
        <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#D1D5DB]">
          <span className="font-semibold text-white">v{sequence.previewVersion}</span>
          <span>·</span>
          <span>{sequence.scenes.length} cảnh</span>
          <span>·</span>
          <span className="text-[#E4B872]">{sequence.totalDuration.toFixed(2)}s</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (hasManualEdits) onSetConfirmRegenAllOpen(true);
              else onRunQuickRegenerate('regenerate_all');
            }}
            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Tạo lại tất cả</span>
          </button>

          <button
            type="button"
            disabled={!activeScene}
            onClick={() =>
              activeScene && onRunQuickRegenerate('regenerate_scene', activeScene.sceneId)
            }
            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-[11px] text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3 h-3 text-[#E4B872]" />
            <span>Đổi cảnh này</span>
          </button>

          {selectedForRegenIds.size > 0 && (
            <button
              type="button"
              onClick={() => onRunQuickRegenerate('regenerate_selected')}
              className="h-7 px-2 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[11px] font-medium text-[#E8C587] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>Làm mới ({selectedForRegenIds.size})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onRunQuickRegenerate('shuffle')}
            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Shuffle className="w-3 h-3" />
            <span>Xáo trộn</span>
          </button>
        </div>
      </div>

      {confirmRegenAllOpen && (
        <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/45 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-100">
          <span>
            Bạn đang có cảnh đã chỉnh thủ công. Tạo lại toàn bộ sẽ ghi đè các chỉnh sửa đó.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onSetConfirmRegenAllOpen(false)}
              className="h-6 px-2.5 rounded bg-white/10 hover:bg-white/15 text-zinc-200 cursor-pointer"
            >
              Giữ lại
            </button>
            <button
              type="button"
              onClick={() => onRunQuickRegenerate('regenerate_all')}
              className="h-6 px-2.5 rounded bg-amber-500 hover:bg-amber-400 text-black font-semibold cursor-pointer"
            >
              Xác nhận
            </button>
          </div>
        </div>
      )}

      {/* Beat & Cut Timeline Strip */}
      <MusicSyncTimelineStrip
        sequence={sequence}
        musicAnalysis={
          sequence.pacingMode === 'rhythm_sequence' ? null : activeMusicAnalysis
        }
        musicAsset={
          sequence.pacingMode === 'rhythm_sequence'
            ? sequence.musicAssetId
              ? mediaMap.get(sequence.musicAssetId)
              : undefined
            : selectedMusicAsset
        }
        mediaMap={mediaMap}
        playheadTime={playheadTime}
        activeSceneId={activeScene?.sceneId ?? null}
        selectedForRegenIds={selectedForRegenIds}
        onSeek={onSeek}
        onSelectScene={onSelectScene}
        onToggleSceneForRegen={onToggleSceneForRegen}
      />

      {/* Compact Active Scene Controls */}
      {activeScene && (
        <div className="p-2.5 rounded-lg bg-[#13161C] border border-white/[0.08] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-[#D4A359]/18 text-[#E4B872] font-mono-tabular font-semibold text-[11px]">
                Cảnh #{activeScene.sceneOrder + 1}
              </span>
              {activeScene.loop && (
                <span className="text-[10.5px] text-[#F5DFB0] inline-flex items-center gap-1">
                  <Repeat className="w-3 h-3" /> Tự lặp
                </span>
              )}
              <span className="font-medium text-white truncate max-w-[240px]">
                {activeSceneAsset?.name || 'Thiếu video'}
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-zinc-400">
              <span>
                {activeScene.timelineIn.toFixed(2)}s → {activeScene.timelineOut.toFixed(2)}s (
                {activeScene.duration.toFixed(2)}s)
              </span>
              <button
                type="button"
                disabled={activeScene.sceneOrder <= 0}
                onClick={() => {
                  const prevScene = sequence.scenes[activeScene.sceneOrder - 1];
                  if (prevScene) {
                    onSelectScene(prevScene.sceneId);
                    onSeek(prevScene.timelineIn);
                  }
                }}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={activeScene.sceneOrder >= sequence.scenes.length - 1}
                onClick={() => {
                  const nextScene = sequence.scenes[activeScene.sceneOrder + 1];
                  if (nextScene) {
                    onSelectScene(nextScene.sceneId);
                    onSeek(nextScene.timelineIn);
                  }
                }}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            {/* Speed */}
            <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.07] space-y-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-zinc-400 inline-flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-[#E4B872]" /> Tốc độ
                </span>
                <span className="font-mono-tabular text-[#E4B872]">
                  {activeSpeed.toFixed(2).replace(/\.00$/, '')}x · {speedLabel}
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={2.5}
                step={0.05}
                value={activeSpeed}
                onChange={(e) =>
                  onChangeSceneSpeed(activeScene.sceneId, Number(e.target.value))
                }
                className="w-full accent-[#D4A359]"
              />
            </div>

            {/* Source In */}
            <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.07] space-y-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-zinc-400">Đoạn gốc</span>
                <span className="font-mono-tabular text-[#E4B872]">
                  {activeScene.sourceIn.toFixed(2)}s–{activeScene.sourceOut.toFixed(2)}s
                </span>
              </div>
              {activeScene.loop ||
              (activeSceneAsset && activeNeededSpan > activeSceneAsset.duration + 0.02) ? (
                <div className="text-[10px] text-amber-200/80">Tự động lặp gọn</div>
              ) : (
                <input
                  type="range"
                  min={0}
                  max={Math.max(
                    0,
                    (activeSceneAsset?.duration ?? activeNeededSpan) - activeNeededSpan
                  )}
                  step={0.05}
                  value={activeScene.sourceIn}
                  onChange={(e) =>
                    onChangeSceneSourceIn(activeScene.sceneId, Number(e.target.value))
                  }
                  className="w-full accent-[#D4A359]"
                />
              )}
            </div>

            {/* Swap video */}
            <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.07] space-y-1">
              <span className="text-[10.5px] text-zinc-400 block">Đổi video cảnh</span>
              <select
                value={activeScene.sourceAssetId}
                onChange={(e) => onSwapSceneVideo(activeScene.sceneId, e.target.value)}
                className="w-full h-7 px-1.5 rounded bg-[#14171F] border border-white/[0.1] text-[11px] text-white"
              >
                {videoAssets
                  .filter((v) => !videoAnalyses[v.id] || videoAnalyses[v.id].canDecode)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.duration.toFixed(1)}s
                      {usedSourceIdsSet.has(v.id) && v.id !== activeScene.sourceAssetId
                        ? ' · đã dùng'
                        : ''}
                      )
                    </option>
                  ))}
              </select>
            </div>

            {/* Mute toggle */}
            <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.07] flex items-center">
              <button
                type="button"
                onClick={() => onToggleSceneMute(activeScene.sceneId)}
                className={`w-full h-8 px-2.5 rounded border text-[11px] font-medium flex items-center justify-between cursor-pointer ${
                  activeScene.muteOriginalAudio
                    ? 'bg-[#14171F] border-white/[0.1] text-zinc-300'
                    : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {activeScene.muteOriginalAudio ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  Âm thanh gốc
                </span>
                <span>{activeScene.muteOriginalAudio ? 'Tắt' : 'Bật'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
