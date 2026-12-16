import { ensureFontReadyForCanvas, loadLogoImage } from './brand3DElements';
import { getGallery3DTemplateById } from './galleryCatalog';
import { MontageMediaManager } from './montage/montageMediaManager';
import {
  drawBackdrop,
  drawBrandTextAndLogoOverlay,
  drawPostEffects,
  MontageRenderCtx,
} from './montage/montagePrimitives';
import { renderCinematicAndDynamic } from './montage/renderCinematicDynamic';
import { renderCollageAndExperimental } from './montage/renderCollageExperimental';
import { renderEditorialAndDocumentary } from './montage/renderEditorialDocumentary';
import {
  buildMontageTimeline,
  evaluateMontageAtTime,
  MontageTimelinePlan,
} from './montageTimeline';
import {
  AnyGalleryTemplateId,
  Gallery3DConfig,
  Gallery3DUploadedPhoto,
  IGalleryRenderEngine,
  IGalleryRenderEnginePrepareOptions,
  MontageTemplateBlueprint,
} from './types';

export class MontageMotionEngine implements IGalleryRenderEngine {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private tempCanvasA: HTMLCanvasElement | null = null;
  private tempCanvasB: HTMLCanvasElement | null = null;

  private media = new MontageMediaManager();
  private blueprint: MontageTemplateBlueprint | null = null;
  private config: Gallery3DConfig | null = null;
  private plan: MontageTimelinePlan | null = null;
  private photos: Gallery3DUploadedPhoto[] = [];

  private logoImage: HTMLImageElement | ImageBitmap | null = null;
  private cachedLogoUrl: string | null | undefined = undefined;
  private width = 960;
  private height = 540;
  private isReady = false;

  get domElement(): HTMLCanvasElement | null {
    return this.canvas;
  }

  get available(): boolean {
    return this.isReady && this.canvas !== null && this.ctx !== null;
  }

  async prepare(
    templateId: AnyGalleryTemplateId,
    photos: Gallery3DUploadedPhoto[],
    config: Gallery3DConfig,
    width: number,
    height: number,
    options?: IGalleryRenderEnginePrepareOptions
  ): Promise<boolean> {
    this.dispose();

    const tpl = getGallery3DTemplateById(templateId);
    if (!tpl.montageBlueprint) return false;

    this.blueprint = tpl.montageBlueprint;
    this.config = { ...config, activeTemplateId: templateId };
    this.photos = photos;
    this.width = Math.max(64, Math.round(width));
    this.height = Math.max(64, Math.round(height));

    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    this.canvas = canvas;
    this.ctx = ctx;
    this.tempCanvasA = document.createElement('canvas');
    this.tempCanvasA.width = this.width;
    this.tempCanvasA.height = this.height;
    this.tempCanvasB = document.createElement('canvas');
    this.tempCanvasB.width = this.width;
    this.tempCanvasB.height = this.height;

    const maxTexSide =
      options?.maxTextureSideOverride ??
      (options?.highResTextures || options?.forExport ? 2048 : 1280);

    await Promise.all([
      this.media.loadAll(photos, maxTexSide),
      this.refreshBrandTextures(this.config),
    ]);

    this.plan = buildMontageTimeline(photos, this.config, this.blueprint);
    this.isReady = true;
    return true;
  }

  async refreshBrandTextures(config: Gallery3DConfig): Promise<void> {
    this.config = { ...config, activeTemplateId: this.config?.activeTemplateId ?? config.activeTemplateId };
    await ensureFontReadyForCanvas(config.textFontFamily);
    if (this.cachedLogoUrl !== config.logoSourceUrl) {
      this.cachedLogoUrl = config.logoSourceUrl;
      this.logoImage = config.logoSourceUrl
        ? await loadLogoImage(config.logoSourceUrl)
        : null;
    }
  }

  updateOverlayConfig(config: Gallery3DConfig): void {
    this.config = { ...config, activeTemplateId: this.config?.activeTemplateId ?? config.activeTemplateId };
    if (this.blueprint && this.photos.length > 0) {
      this.plan = buildMontageTimeline(this.photos, this.config, this.blueprint);
    }
  }

  getPhotoPresentationWindow(photoId: string) {
    if (!this.plan) return null;
    const slot = this.plan.scenes.find((s) => s.photo.id === photoId) ?? this.plan.scenes[0];
    if (!slot) return null;
    const focusTimeSec = (slot.holdStartSec + slot.holdEndSec) * 0.5;
    return {
      photoId: slot.photo.id,
      focusTimeSec,
      startTimeSec: slot.startSec,
      endTimeSec: slot.endSec,
    };
  }

  async updateSinglePhotoFraming(_photo: Gallery3DUploadedPhoto, config: Gallery3DConfig): Promise<void> {
    this.config = {
      ...config,
      activeTemplateId: this.config?.activeTemplateId ?? config.activeTemplateId,
    };
  }

  async prepareFrameForExport(timeSec: number): Promise<void> {
    await this.media.prepareVideosAtTime(timeSec);
  }

  renderAtTime(timeSec: number, isPlaying = false, forceSeek = false): void {
    if (!this.isReady || !this.ctx || !this.config || !this.blueprint || !this.plan) {
      return;
    }
    if (!this.tempCanvasA || !this.tempCanvasB) return;

    this.media.syncLiveVideos(timeSec, isPlaying, forceSeek);

    const ev = evaluateMontageAtTime(this.plan, timeSec);
    if (!ev) return;

    const rc: MontageRenderCtx = {
      ctx: this.ctx,
      w: this.width,
      h: this.height,
      media: this.media,
      config: this.config,
      blueprint: this.blueprint,
      effectScale: this.config.effectIntensity ?? 1,
      timeSec,
      durationSec: this.plan.totalDurationSec,
      logoImage: this.logoImage,
      tempCanvasA: this.tempCanvasA,
      tempCanvasB: this.tempCanvasB,
    };

    this.ctx.clearRect(0, 0, this.width, this.height);
    drawBackdrop(rc);

    const rendered =
      renderCinematicAndDynamic(rc, this.plan, ev) ||
      renderEditorialAndDocumentary(rc, this.plan, ev) ||
      renderCollageAndExperimental(rc, this.plan, ev);

    if (rendered) {
      drawPostEffects(rc);
      drawBrandTextAndLogoOverlay(rc);
    }
  }

  dispose(): void {
    this.isReady = false;
    this.media.dispose();
    this.canvas = null;
    this.ctx = null;
    this.tempCanvasA = null;
    this.tempCanvasB = null;
    this.plan = null;
    this.logoImage = null;
    this.cachedLogoUrl = undefined;
  }
}
