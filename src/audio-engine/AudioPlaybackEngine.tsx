import React, { useEffect, useRef } from 'react';
import { AudioClip, MediaAsset, TimelineTrack } from '../types/studio';
import { clamp } from '../utils/timecode';
import { computeClipFadeAlpha } from '../utils/canvasOverlayRenderer';

interface AudioPlaybackEngineProps {
  audioClips: AudioClip[];
  media: MediaAsset[];
  tracks?: TimelineTrack[];
  playheadTime: number;
  isPlaying: boolean;
}

interface WebAudioNodePair {
  ctx: AudioContext;
  gainNode: GainNode;
}

export const AudioPlaybackEngine: React.FC<AudioPlaybackEngineProps> = ({
  audioClips,
  media,
  tracks,
  playheadTime,
  isPlaying,
}) => {
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const nodeMapRef = useRef<WeakMap<HTMLAudioElement, WebAudioNodePair>>(new WeakMap());
  const failedNodesRef = useRef<WeakSet<HTMLAudioElement>>(new WeakSet());

  const ensureAudioContext = (): AudioContext | null => {
    if (audioCtxRef.current) return audioCtxRef.current;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      audioCtxRef.current = new AudioCtx();
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const getOrCreateGainNode = (el: HTMLAudioElement): WebAudioNodePair | null => {
    const existing = nodeMapRef.current.get(el);
    if (existing) return existing;
    if (failedNodesRef.current.has(el)) return null;

    const ctx = ensureAudioContext();
    if (!ctx) return null;

    try {
      const source = ctx.createMediaElementSource(el);
      const gainNode = ctx.createGain();
      gainNode.gain.value = 1;
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      const pair: WebAudioNodePair = { ctx, gainNode };
      nodeMapRef.current.set(el, pair);
      return pair;
    } catch {
      failedNodesRef.current.add(el);
      return null;
    }
  };

  useEffect(() => {
    const wakeContext = () => {
      const ctx = audioCtxRef.current;
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', wakeContext, { passive: true });
    window.addEventListener('keydown', wakeContext, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', wakeContext);
      window.removeEventListener('keydown', wakeContext);
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const hiddenOrMutedTrackIds = new Set(
      (tracks ?? [])
        .filter((t) => t.visible === false || t.muted)
        .map((t) => t.id)
    );

    const anyForegroundActive = audioClips.some(
      (c) =>
        !hiddenOrMutedTrackIds.has(c.trackId) &&
        !c.muted &&
        c.audioRole &&
        c.audioRole !== 'bgm' &&
        playheadTime >= c.startTime &&
        playheadTime < c.startTime + c.duration
    );

    if (isPlaying && audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    for (const clip of audioClips) {
      const el = audioRefs.current.get(clip.id);
      if (!el) continue;

      // Preserve original audio playback speed and pitch
      if (el.playbackRate !== 1) {
        el.playbackRate = 1;
      }
      if ('preservesPitch' in el && !el.preservesPitch) {
        el.preservesPitch = true;
      }

      const pair = getOrCreateGainNode(el);
      const isTrackMuted = hiddenOrMutedTrackIds.has(clip.trackId);
      const isActive =
        !isTrackMuted &&
        playheadTime >= clip.startTime &&
        playheadTime < clip.startTime + clip.duration;

      const effectiveBaseVol = clip.volume * (clip.gain ?? 1);
      if (!isActive || clip.muted || effectiveBaseVol <= 0.001) {
        if (pair) {
          pair.gainNode.gain.setTargetAtTime(0, pair.ctx.currentTime, 0.01);
        } else {
          el.volume = 0;
        }
        if (!el.paused) el.pause();
        continue;
      }

      const fadeMultiplier = computeClipFadeAlpha(
        clip.startTime,
        clip.duration,
        clip.fadeIn,
        clip.fadeOut,
        playheadTime
      );
      const duckMultiplier =
        clip.duckingEnabled && (clip.audioRole ?? 'bgm') === 'bgm' && anyForegroundActive
          ? 1 - clamp(clip.duckingAmount ?? 0.55, 0, 0.9)
          : 1;

      const targetGain = clamp(effectiveBaseVol * fadeMultiplier * duckMultiplier, 0, 2.5);

      if (pair) {
        if (isPlaying && pair.ctx.state === 'suspended') {
          pair.ctx.resume().catch(() => {});
        }
        el.volume = 1;
        pair.gainNode.gain.setTargetAtTime(targetGain, pair.ctx.currentTime, 0.012);
      } else {
        el.volume = clamp(targetGain, 0, 1);
      }

      const srcSpan = Math.max(0.2, clip.outPoint - clip.inPoint || clip.duration);
      const elapsed = Math.max(0, playheadTime - clip.startTime);
      const targetSourceTime = clip.loop
        ? Math.max(0, clip.inPoint + (elapsed % srcSpan))
        : Math.max(0, clip.inPoint + elapsed);

      if (isPlaying) {
        const driftThreshold = el.paused ? 0.04 : 0.25;
        if (el.readyState >= 1 && Math.abs(el.currentTime - targetSourceTime) > driftThreshold) {
          try {
            el.currentTime = targetSourceTime;
          } catch {
            // ignore seek before ready
          }
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      } else {
        if (!el.paused) el.pause();
        if (el.readyState >= 1 && Math.abs(el.currentTime - targetSourceTime) > 0.04) {
          try {
            el.currentTime = targetSourceTime;
          } catch {
            // ignore
          }
        }
      }
    }
  }, [audioClips, tracks, playheadTime, isPlaying]);

  return (
    <div className="hidden" aria-hidden="true">
      {audioClips.map((clip) => {
        const asset = media.find((m) => m.id === clip.mediaId);
        if (!asset?.objectUrl) return null;
        return (
          <audio
            key={clip.id}
            ref={(node) => {
              if (node) audioRefs.current.set(clip.id, node);
              else audioRefs.current.delete(clip.id);
            }}
            src={asset.objectUrl}
            preload="auto"
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              const elapsed = Math.max(0, playheadTime - clip.startTime);
              const target = Math.max(0, clip.inPoint + elapsed);
              if (Math.abs(el.currentTime - target) > 0.05) {
                try {
                  el.currentTime = target;
                } catch {
                  // ignore
                }
              }
            }}
          />
        );
      })}
    </div>
  );
};
