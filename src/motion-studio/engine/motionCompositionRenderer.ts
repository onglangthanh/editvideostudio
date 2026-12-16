import { LoadedMotionAssets } from '../motionAssetAdapter';
import { MotionTemplateDefinition, MotionUserInputs } from '../types';
import { renderMotionScene2D } from './motionRenderer2D';
import {
  MotionRenderer3D,
  MotionRenderer3DPrepareOptions,
} from './motionRenderer3D';
import { evaluateMotionScene } from './motionSceneEvaluator';

/**
 * Unified composition renderer guaranteeing 1:1 parity between live Preview
 * and final MP4 Export across 2D, 3D (Three.js), and Hybrid templates.
 */
export class MotionCompositionRenderer {
  private template: MotionTemplateDefinition | null = null;
  private inputs: MotionUserInputs | null = null;
  private assets: LoadedMotionAssets | null = null;
  private renderer3D: MotionRenderer3D | null = null;
  private width = 720;
  private height = 1280;
  private use3D = false;

  async prepare(
    template: MotionTemplateDefinition,
    inputs: MotionUserInputs,
    assets: LoadedMotionAssets,
    width: number,
    height: number,
    options?: MotionRenderer3DPrepareOptions
  ): Promise<void> {
    this.dispose();
    this.template = template;
    this.inputs = inputs;
    this.assets = assets;
    this.width = Math.max(16, Math.round(width));
    this.height = Math.max(16, Math.round(height));

    const engine = template.sceneConfig.renderEngine;
    const arch = template.sceneConfig.archetype;
    const is3dHybridArchetype =
      engine === '3d' ||
      (engine === 'hybrid' &&
        (arch === 'hero_3d_detail' ||
          arch === 'kinetic_to_orbit' ||
          arch === 'perspective_split_3d' ||
          arch.includes('3d')));

    if (is3dHybridArchetype) {
      const r3d = new MotionRenderer3D();
      const ok = await r3d.prepare(template, assets, this.width, this.height, options);
      if (ok) {
        this.renderer3D = r3d;
        this.use3D = true;
      } else {
        r3d.dispose();
        this.use3D = false;
      }
    } else {
      this.use3D = false;
    }
  }

  updateInputs(inputs: MotionUserInputs): void {
    this.inputs = inputs;
  }

  private shouldRender3DAtTime(timeSec: number): boolean {
    if (!this.use3D || !this.renderer3D?.available || !this.template) return false;
    const arch = this.template.sceneConfig.archetype;
    const dur = Math.max(4, this.template.durationSec);
    if (arch === 'hero_3d_detail') {
      // D04: Act 1 (3D Orbit) -> Act 2 (Pure 2D Detail Cards)
      return timeSec < Math.min(5.0, dur * 0.38);
    }
    if (arch === 'kinetic_to_orbit') {
      // D07: Act 1 (Pure 2D Kinetic Montage) -> Act 2 (3D Orbit Finale)
      return timeSec >= Math.min(4.5, dur * 0.36);
    }
    return true;
  }

  renderFrame(
    targetCanvas: HTMLCanvasElement | OffscreenCanvas,
    timeSec: number
  ): void {
    if (!this.template || !this.inputs || !this.assets) return;

    if (targetCanvas.width !== this.width) targetCanvas.width = this.width;
    if (targetCanvas.height !== this.height) targetCanvas.height = this.height;

    const ctx = targetCanvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) return;

    const photoCount = Math.max(1, this.assets.photos.length);
    const scene = evaluateMotionScene(
      this.template,
      this.inputs.textValues,
      photoCount,
      timeSec,
      this.width,
      this.height
    );

    const active3D = this.shouldRender3DAtTime(timeSec);
    const arch = this.template.sceneConfig.archetype;

    if (active3D && this.renderer3D?.webglCanvas) {
      if (arch === 'perspective_split_3d') {
        // D14: Draw 2D architectural split background & typography first, then overlay transparent WebGL 3D cards!
        renderMotionScene2D(ctx, this.template, scene, this.assets, {
          foregroundOnly: false,
        });
        this.renderer3D.renderFrame(timeSec);
        ctx.drawImage(this.renderer3D.webglCanvas, 0, 0, this.width, this.height);
        // Re-render 2D foreground texts & logo crisply on top
        renderMotionScene2D(ctx, this.template, scene, this.assets, {
          foregroundOnly: true,
        });
        return;
      }

      this.renderer3D.renderFrame(timeSec);
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.drawImage(this.renderer3D.webglCanvas, 0, 0, this.width, this.height);
      renderMotionScene2D(ctx, this.template, scene, this.assets, {
        foregroundOnly: true,
      });
      return;
    }

    renderMotionScene2D(ctx, this.template, scene, this.assets, {
      foregroundOnly: false,
    });
  }

  dispose(): void {
    if (this.renderer3D) {
      this.renderer3D.dispose();
      this.renderer3D = null;
    }
    this.use3D = false;
    this.template = null;
    this.inputs = null;
    this.assets = null;
  }
}
