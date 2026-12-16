import { LoadedMotionAssets, loadMotionAssetsForRender } from '../motionAssetAdapter';
import { MotionAspectRatio, MotionTemplateDefinition, MotionUserInputs } from '../types';
import { MotionCompositionRenderer } from './motionCompositionRenderer';
import { SharedWebglPreviewHost } from './motionRenderer3D';

export const AUTO_PREVIEW_WIDTH = 400;
export const AUTO_PREVIEW_HEIGHT = 225;

let sharedAssetsPromise: Promise<LoadedMotionAssets> | null = null;
let sharedWebglHostPromise: Promise<SharedWebglPreviewHost | null> | null = null;

function buildDemoInputsForTemplate(
  tpl: MotionTemplateDefinition,
  ratio: MotionAspectRatio
): MotionUserInputs {
  const textValues: Record<string, string> = {};
  for (const f of tpl.textFields) {
    textValues[f.id] = f.defaultValue;
  }
  return {
    aspectRatio: ratio,
    photos: [],
    textValues,
    useLogo: false,
    useAudio: false,
  };
}

async function getSharedDemoAssets(): Promise<LoadedMotionAssets> {
  if (!sharedAssetsPromise) {
    const dummyInputs: MotionUserInputs = {
      aspectRatio: '16:9',
      photos: [],
      textValues: {},
      useLogo: false,
      useAudio: false,
    };
    sharedAssetsPromise = loadMotionAssetsForRender(dummyInputs, {
      maxPhotoSidePx: 380,
      fallbackPhotoCount: 8,
      accentColor: '#D4A359',
    }).then((assets) => ({
      ...assets,
      // Non-owning wrapper so individual card renderers never dispose the shared bitmaps
      dispose: () => {},
    }));
  }
  return sharedAssetsPromise;
}

async function getSharedWebglHost(): Promise<SharedWebglPreviewHost | null> {
  if (!sharedWebglHostPromise) {
    sharedWebglHostPromise = (async () => {
      try {
        const THREE = await import('three');
        const { RoomEnvironment } = await import(
          'three/examples/jsm/environments/RoomEnvironment.js'
        );

        const canvas = document.createElement('canvas');
        canvas.width = AUTO_PREVIEW_WIDTH;
        canvas.height = AUTO_PREVIEW_HEIGHT;

        const gl =
          canvas.getContext('webgl2', {
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: true,
          }) ||
          canvas.getContext('webgl', {
            alpha: true,
            antialias: true,
            preserveDrawingBuffer: true,
          });

        if (!gl) return null;

        let isSoftware = false;
        try {
          const dbg = gl.getExtension('WEBGL_debug_renderer_info');
          if (dbg) {
            const str = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
            isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(str);
          }
        } catch {
          // ignore
        }

        const renderer = new THREE.WebGLRenderer({
          canvas,
          context: gl as WebGLRenderingContext,
          alpha: true,
          antialias: !isSoftware,
          preserveDrawingBuffer: true,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(AUTO_PREVIEW_WIDTH, AUTO_PREVIEW_HEIGHT, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;

        let envTexture: import('three').Texture | null = null;
        if (!isSoftware) {
          const pmrem = new THREE.PMREMGenerator(renderer);
          const roomEnv = new RoomEnvironment();
          const envRT = pmrem.fromScene(roomEnv, 0.04);
          roomEnv.dispose();
          pmrem.dispose();
          envTexture = envRT.texture;
        }

        return {
          THREE,
          renderer,
          canvas,
          envTexture,
          width: AUTO_PREVIEW_WIDTH,
          height: AUTO_PREVIEW_HEIGHT,
          isSoftware,
        };
      } catch {
        return null;
      }
    })();
  }
  return sharedWebglHostPromise;
}

interface CardSlot {
  id: string;
  canvas: HTMLCanvasElement;
  template: MotionTemplateDefinition;
  ratio: MotionAspectRatio;
  visible: boolean;
  preparing: boolean;
  ready: boolean;
  disposed: boolean;
  renderer: MotionCompositionRenderer | null;
  lastRenderedAt: number;
  phaseOffsetSec: number;
  offscreenTimer: number | null;
  onReady?: () => void;
}

class AutoPreviewScheduler {
  private slots = new Map<HTMLCanvasElement, CardSlot>();
  private observer: IntersectionObserver | null = null;
  private rafId: number | null = null;
  private paused = false;
  private roundRobinCursor = 0;
  private pauseListeners = new Set<(paused: boolean) => void>();
  private isSoftwareMode = false;
  private slowFrameMode = false;
  private lastGlobalRenderAt = 0;
  private prepareQueue: CardSlot[] = [];
  private preparingLoopRunning = false;

  private ensureObserver(): IntersectionObserver | null {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return null;
    }
    if (!this.observer) {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const canvas = entry.target as HTMLCanvasElement;
            const slot = this.slots.get(canvas);
            if (!slot || slot.disposed) continue;
            slot.visible = entry.isIntersecting;
            if (slot.visible) {
              if (slot.offscreenTimer !== null) {
                window.clearTimeout(slot.offscreenTimer);
                slot.offscreenTimer = null;
              }
              this.enqueuePrepare(slot);
              this.ensureLoop();
            } else if (slot.offscreenTimer === null) {
              // Release offscreen 3D geometries/materials after 6s to keep GPU memory tight
              slot.offscreenTimer = window.setTimeout(() => {
                slot.offscreenTimer = null;
                if (!slot.visible && !slot.disposed && slot.renderer) {
                  slot.renderer.dispose();
                  slot.renderer = null;
                  slot.ready = false;
                }
              }, 6000);
            }
          }
        },
        { rootMargin: '120px 0px' }
      );
    }
    return this.observer;
  }

  private enqueuePrepare(slot: CardSlot): void {
    if (slot.disposed || slot.ready || slot.preparing) return;
    if (!this.prepareQueue.includes(slot)) {
      this.prepareQueue.push(slot);
    }
    if (!this.preparingLoopRunning) {
      void this.drainPrepareQueue();
    }
  }

  private async drainPrepareQueue(): Promise<void> {
    if (this.preparingLoopRunning) return;
    this.preparingLoopRunning = true;
    try {
      while (this.prepareQueue.length > 0) {
        const next = this.prepareQueue.shift();
        if (!next || next.disposed || !next.visible || next.ready || next.preparing) {
          continue;
        }
        await this.prepareSlot(next);
        // Yield a frame between slot initializations so UI clicks/scrolls stay responsive
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, this.isSoftwareMode || this.slowFrameMode ? 24 : 8);
        });
      }
    } finally {
      this.preparingLoopRunning = false;
      if (this.prepareQueue.length > 0) {
        void this.drainPrepareQueue();
      }
    }
  }

  private async prepareSlot(slot: CardSlot): Promise<void> {
    if (slot.disposed || slot.ready || slot.preparing) return;
    slot.preparing = true;
    try {
      const [allAssets, sharedHost] = await Promise.all([
        getSharedDemoAssets(),
        slot.template.sceneConfig.renderEngine === '3d' ||
        slot.template.sceneConfig.renderEngine === 'hybrid'
          ? getSharedWebglHost()
          : Promise.resolve(null),
      ]);
      if (slot.disposed) return;

      if (sharedHost?.isSoftware) {
        this.isSoftwareMode = true;
      }

      const count = Math.max(
        1,
        Math.min(allAssets.photos.length, slot.template.photoSlots.recommendedCount)
      );
      const slicedAssets: LoadedMotionAssets = {
        ...allAssets,
        photos: allAssets.photos.slice(0, count),
        dispose: () => {},
      };

      const inputs = buildDemoInputsForTemplate(slot.template, slot.ratio);
      const renderer = new MotionCompositionRenderer();
      await renderer.prepare(
        slot.template,
        inputs,
        slicedAssets,
        AUTO_PREVIEW_WIDTH,
        AUTO_PREVIEW_HEIGHT,
        sharedHost
          ? {
              sharedHost,
              textureSize: sharedHost.isSoftware ? [180, 232] : [280, 360],
            }
          : undefined
      );

      if (slot.disposed) {
        renderer.dispose();
        return;
      }

      slot.renderer = renderer;
      slot.ready = true;
      slot.preparing = false;

      // Render an expressive initial frame immediately, synced with playback clock
      const dur = Math.max(4, slot.template.durationSec);
      const initTime = ((performance.now() / 1000) + slot.phaseOffsetSec) % dur;
      const t0 = performance.now();
      renderer.renderFrame(slot.canvas, initTime);
      const elapsed = performance.now() - t0;
      if (elapsed > 35) {
        this.slowFrameMode = true;
      }
      slot.lastRenderedAt = performance.now();
      slot.onReady?.();
      this.ensureLoop();
    } catch {
      slot.preparing = false;
    }
  }

  private ensureLoop(): void {
    if (this.paused || this.rafId !== null) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const hasVisible = Array.from(this.slots.values()).some((s) => s.visible && !s.disposed);
    if (!hasVisible) return;

    const tick = (now: number) => {
      this.rafId = null;
      if (this.paused) return;

      const visibleReady = Array.from(this.slots.values()).filter(
        (s) => s.visible && s.ready && s.renderer && !s.disposed
      );

      if (visibleReady.length === 0) {
        if (Array.from(this.slots.values()).some((s) => s.visible && !s.disposed)) {
          this.rafId = requestAnimationFrame(tick);
        }
        return;
      }

      const throttled = this.isSoftwareMode || this.slowFrameMode;
      if (throttled && now - this.lastGlobalRenderAt < 85) {
        this.rafId = requestAnimationFrame(tick);
        return;
      }

      // Render up to 3 cards (or 1 on software/slow WebGL) per RAF frame within a 14ms budget
      // so scrolling and clicks remain responsive.
      const maxPerTick = Math.min(visibleReady.length, throttled ? 1 : 3);
      const minInterval = throttled ? 220 : 46;
      const frameStart = performance.now();
      let rendered = 0;
      const total = visibleReady.length;

      for (let step = 0; step < total && rendered < maxPerTick; step += 1) {
        const idx = (this.roundRobinCursor + step) % total;
        const slot = visibleReady[idx];
        if (now - slot.lastRenderedAt >= minInterval && slot.renderer) {
          const dur = Math.max(4, slot.template.durationSec);
          const t = ((now / 1000) + slot.phaseOffsetSec) % dur;
          const t0 = performance.now();
          slot.renderer.renderFrame(slot.canvas, t);
          const elapsed = performance.now() - t0;
          if (elapsed > 35) {
            this.slowFrameMode = true;
          }
          slot.lastRenderedAt = now;
          this.lastGlobalRenderAt = now;
          rendered += 1;
          if (performance.now() - frameStart > 14) {
            break;
          }
        }
      }

      this.roundRobinCursor = (this.roundRobinCursor + 1) % Math.max(1, total);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  register(
    canvas: HTMLCanvasElement,
    template: MotionTemplateDefinition,
    ratio: MotionAspectRatio,
    phaseIndex: number,
    onReady?: () => void
  ): () => void {
    this.unregister(canvas);

    const slot: CardSlot = {
      id: template.id,
      canvas,
      template,
      ratio,
      visible: false,
      preparing: false,
      ready: false,
      disposed: false,
      renderer: null,
      lastRenderedAt: 0,
      phaseOffsetSec: (phaseIndex % 5) * 0.65,
      offscreenTimer: null,
      onReady,
    };

    this.slots.set(canvas, slot);
    const obs = this.ensureObserver();
    if (obs) {
      obs.observe(canvas);
    } else {
      slot.visible = true;
      this.enqueuePrepare(slot);
    }

    return () => this.unregister(canvas);
  }

  unregister(canvas: HTMLCanvasElement): void {
    const existing = this.slots.get(canvas);
    if (!existing) return;
    existing.disposed = true;
    if (existing.offscreenTimer !== null) {
      window.clearTimeout(existing.offscreenTimer);
      existing.offscreenTimer = null;
    }
    this.observer?.unobserve(canvas);
    existing.renderer?.dispose();
    existing.renderer = null;
    this.slots.delete(canvas);
  }

  isPaused(): boolean {
    return this.paused;
  }

  subscribePause(listener: (paused: boolean) => void): () => void {
    this.pauseListeners.add(listener);
    return () => {
      this.pauseListeners.delete(listener);
    };
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else {
      this.ensureLoop();
    }
    for (const listener of this.pauseListeners) {
      listener(paused);
    }
  }
}

export const autoPreviewScheduler = new AutoPreviewScheduler();
