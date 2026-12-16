import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createGalleryRenderEngine } from './engineFactory';
import { detectSoftwareWebGL, Gallery3DSharedHost } from './Gallery3DEngine';
import { createDemoGalleryPhotos } from './photoTextureManager';
import {
  Gallery3DTemplateDefinition,
  Gallery3DUploadedPhoto,
  IGalleryRenderEngine,
} from './types';

export const THUMB_W = 384;
export const THUMB_H = 216;

let sharedHostPromise: Promise<Gallery3DSharedHost | null> | null = null;
let sharedDemoPhotos: Gallery3DUploadedPhoto[] | null = null;

function getSharedDemoPhotos(): Gallery3DUploadedPhoto[] {
  if (!sharedDemoPhotos) {
    sharedDemoPhotos = createDemoGalleryPhotos(8);
  }
  return sharedDemoPhotos;
}

async function getSharedThumbHost(): Promise<Gallery3DSharedHost | null> {
  if (!sharedHostPromise) {
    sharedHostPromise = (async () => {
      try {
        const isSoftwareGl = detectSoftwareWebGL();
        const canvas = document.createElement('canvas');
        canvas.width = THUMB_W;
        canvas.height = THUMB_H;

        const renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: !isSoftwareGl,
          alpha: false,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(THUMB_W, THUMB_H, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.autoClear = false;

        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envRT = pmrem.fromScene(roomEnv, 0.04);
        roomEnv.dispose();
        pmrem.dispose();

        return {
          renderer,
          canvas,
          envTexture: envRT.texture,
          isSoftwareGl,
          maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        };
      } catch {
        return null;
      }
    })();
  }
  return sharedHostPromise;
}

interface ThumbSlot {
  canvas: HTMLCanvasElement;
  template: Gallery3DTemplateDefinition;
  visible: boolean;
  preparing: boolean;
  ready: boolean;
  disposed: boolean;
  engine: IGalleryRenderEngine | null;
  lastRenderedAt: number;
  phaseOffset: number;
  offscreenTimer: number | null;
}

class GalleryPreviewScheduler {
  private slots = new Map<HTMLCanvasElement, ThumbSlot>();
  private observer: IntersectionObserver | null = null;
  private rafId: number | null = null;
  private paused = false;
  private cursor = 0;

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
              void this.prepareSlot(slot);
              this.ensureLoop();
            } else if (slot.offscreenTimer === null) {
              slot.offscreenTimer = window.setTimeout(() => {
                slot.offscreenTimer = null;
                if (!slot.visible && !slot.disposed && slot.engine) {
                  slot.engine.dispose();
                  slot.engine = null;
                  slot.ready = false;
                }
              }, 4500);
            }
          }
        },
        { rootMargin: '140px 0px' }
      );
    }
    return this.observer;
  }

  private async prepareSlot(slot: ThumbSlot): Promise<void> {
    if (slot.disposed || slot.ready || slot.preparing) return;
    slot.preparing = true;
    try {
      const needsWebGL = slot.template.engineKind === 'threejs_3d';
      const host = needsWebGL ? await getSharedThumbHost() : undefined;
      if (slot.disposed || (needsWebGL && !host)) {
        slot.preparing = false;
        return;
      }

      const engine = createGalleryRenderEngine(slot.template.id);
      const ok = await engine.prepare(
        slot.template.id,
        getSharedDemoPhotos(),
        {
          ...slot.template.defaultConfig,
          aspectRatio: '16:9',
          totalDurationSec: 12,
          particleDensity: Math.min(0.45, slot.template.defaultConfig.particleDensity),
          textEnabled: false,
          logoEnabled: false,
        },
        THUMB_W,
        THUMB_H,
        {
          sharedHost: host ?? undefined,
          maxTextureSideOverride: 256,
          pixelRatioOverride: 1,
        }
      );

      if (slot.disposed || !ok) {
        engine.dispose();
        slot.preparing = false;
        return;
      }

      slot.engine = engine;
      slot.ready = true;
      slot.preparing = false;

      const dur = 12;
      const t0 = ((performance.now() / 1000) + slot.phaseOffset) % dur;
      this.blitEngineFrame(slot, t0);
      slot.lastRenderedAt = performance.now();
      this.ensureLoop();
    } catch {
      slot.preparing = false;
    }
  }

  private blitEngineFrame(slot: ThumbSlot, timeSec: number): void {
    if (!slot.engine || !slot.engine.domElement) return;
    slot.engine.renderAtTime(timeSec);
    const ctx = slot.canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(slot.engine.domElement, 0, 0, slot.canvas.width, slot.canvas.height);
    }
  }

  private ensureLoop(): void {
    if (this.paused || this.rafId !== null) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const hasVisible = Array.from(this.slots.values()).some((s) => s.visible && !s.disposed);
    if (!hasVisible) return;

    const tick = (now: number) => {
      this.rafId = null;
      if (this.paused) return;

      const visibleReady = Array.from(this.slots.values()).filter(
        (s) => s.visible && s.ready && s.engine && !s.disposed
      );

      if (visibleReady.length === 0) {
        if (Array.from(this.slots.values()).some((s) => s.visible && !s.disposed)) {
          this.rafId = requestAnimationFrame(tick);
        }
        return;
      }

      const maxPerTick = Math.min(visibleReady.length, 4);
      let rendered = 0;
      const total = visibleReady.length;

      for (let step = 0; step < total && rendered < maxPerTick; step += 1) {
        const idx = (this.cursor + step) % total;
        const slot = visibleReady[idx];
        if (now - slot.lastRenderedAt >= 65) {
          const t = ((now / 1000) + slot.phaseOffset) % 12;
          this.blitEngineFrame(slot, t);
          slot.lastRenderedAt = now;
          rendered += 1;
        }
      }

      this.cursor = (this.cursor + 1) % Math.max(1, total);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  register(
    canvas: HTMLCanvasElement,
    template: Gallery3DTemplateDefinition,
    phaseIndex: number
  ): () => void {
    this.unregister(canvas);
    const slot: ThumbSlot = {
      canvas,
      template,
      visible: false,
      preparing: false,
      ready: false,
      disposed: false,
      engine: null,
      lastRenderedAt: 0,
      phaseOffset: phaseIndex * 0.95,
      offscreenTimer: null,
    };
    this.slots.set(canvas, slot);
    const obs = this.ensureObserver();
    if (obs) {
      obs.observe(canvas);
    } else {
      slot.visible = true;
      void this.prepareSlot(slot);
    }
    return () => this.unregister(canvas);
  }

  unregister(canvas: HTMLCanvasElement): void {
    const slot = this.slots.get(canvas);
    if (!slot) return;
    slot.disposed = true;
    if (slot.offscreenTimer !== null) {
      window.clearTimeout(slot.offscreenTimer);
      slot.offscreenTimer = null;
    }
    this.observer?.unobserve(canvas);
    slot.engine?.dispose();
    slot.engine = null;
    this.slots.delete(canvas);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else {
      this.ensureLoop();
    }
  }
}

export const galleryPreviewScheduler = new GalleryPreviewScheduler();
