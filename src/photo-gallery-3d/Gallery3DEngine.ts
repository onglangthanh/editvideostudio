import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BrandPoseOutput,
  createLogoBadgeTexture,
  createTextPlaqueTexture,
  ensureFontReadyForCanvas,
  loadLogoImage,
  LogoBadgeTextureResult,
  TextPlaqueTextureResult,
} from './brand3DElements';
import {
  buildChoreographyPlan,
  Gallery3DChoreographyPlan,
  PlannedPhotoNode,
} from './choreographyPlanner';
import { evaluateBrand3DPose } from './brand3DElements';
import { resolveEffectiveCardAspect } from './framingMath';
import {
  buildPhotoTextures,
  buildSinglePhotoTextureEntry,
  Gallery3DTextureEntry,
} from './photoTextureManager';
import {
  createAtmosphericBackdropMaterial,
  createFocusHaloMaterial,
  createLightParticlesMaterial,
} from './shaders';
import {
  AnyGalleryTemplateId,
  Gallery3DConfig,
  Gallery3DTemplateId,
  Gallery3DUploadedPhoto,
  IGalleryRenderEngine,
  PhotoPresentationWindow,
} from './types';

interface PhotoSceneObject {
  plan: PlannedPhotoNode;
  pivot: THREE.Group;
  bezelMesh: THREE.Mesh;
  frontPhoto: THREE.Mesh;
  backPhoto: THREE.Mesh;
  haloMesh: THREE.Mesh;
  reflMesh: THREE.Mesh | null;
  frameMat: THREE.MeshStandardMaterial;
  photoMat: THREE.MeshBasicMaterial;
  haloMat: THREE.ShaderMaterial;
  reflectionMat: THREE.MeshBasicMaterial | null;
}

interface BrandMeshBundle {
  pivot: THREE.Group;
  faceMat: THREE.MeshBasicMaterial;
  chassisMat: THREE.MeshStandardMaterial | null;
  haloMat: THREE.ShaderMaterial;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  hasContent: boolean;
}

export interface Gallery3DSharedHost {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
  envTexture: THREE.Texture;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
}

export interface Gallery3DEnginePrepareOptions {
  sharedHost?: Gallery3DSharedHost;
  highResTextures?: boolean;
  maxTextureSideOverride?: number;
  pixelRatioOverride?: number;
  forExport?: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function smoothBell(x: number, center: number, halfSpan: number): number {
  const dist = Math.abs(x - center);
  if (dist >= halfSpan) return 0;
  const u = 1 - dist / halfSpan;
  return u * u * (3 - 2 * u);
}

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class Gallery3DEngine implements IGalleryRenderEngine {
  private renderer: THREE.WebGLRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ownsRenderer = true;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private ownsEnv = true;
  private isSoftwareGl = false;

  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private backdropScene: THREE.Scene | null = null;
  private backdropCamera: THREE.OrthographicCamera | null = null;
  private backdropMat: THREE.ShaderMaterial | null = null;

  private plan: Gallery3DChoreographyPlan | null = null;
  private config: Gallery3DConfig | null = null;
  private templateId: Gallery3DTemplateId = 'A1_infinite_tunnel';

  private photoObjects: PhotoSceneObject[] = [];
  private textureEntries: Map<string, Gallery3DTextureEntry> = new Map();
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  private camPosCurve: THREE.CatmullRomCurve3 | null = null;
  private camLookCurve: THREE.CatmullRomCurve3 | null = null;
  private particlesMat: THREE.ShaderMaterial | null = null;
  private runnerLights: THREE.Mesh[] = [];
  private spotLight: THREE.SpotLight | null = null;
  private spotTarget: THREE.Object3D | null = null;
  private maxAnisotropy = 4;

  // 3D Text & 3D Logo scene objects & GPU assets
  private textBundle: BrandMeshBundle | null = null;
  private logoBundle: BrandMeshBundle | null = null;
  private textTexRes: TextPlaqueTextureResult | null = null;
  private logoTexRes: LogoBadgeTextureResult | null = null;
  private cachedLogoUrl: string | null | undefined = undefined;
  private cachedLogoImg: HTMLImageElement | ImageBitmap | null = null;
  private brandRefreshSeq = 0;

  private width = 960;
  private height = 540;

  // Pre-allocated scratch math helpers (zero GC in render loop)
  private readonly _camPos = new THREE.Vector3();
  private readonly _camLook = new THREE.Vector3();
  private readonly _tmpVec = new THREE.Vector3();
  private readonly _textPose: BrandPoseOutput = {
    pos: new THREE.Vector3(),
    rot: new THREE.Euler(0, 0, 0, 'YXZ'),
    scale: 1,
    alpha: 1,
    haloIntensity: 0,
    visible: false,
  };
  private readonly _logoPose: BrandPoseOutput = {
    pos: new THREE.Vector3(),
    rot: new THREE.Euler(0, 0, 0, 'YXZ'),
    scale: 1,
    alpha: 1,
    haloIntensity: 0,
    visible: false,
  };

  get domElement(): HTMLCanvasElement | null {
    return this.canvas;
  }

  get available(): boolean {
    return this.renderer !== null && this.scene !== null && this.camera !== null;
  }

  async prepare(
    templateId: AnyGalleryTemplateId,
    photos: Gallery3DUploadedPhoto[],
    config: Gallery3DConfig,
    width: number,
    height: number,
    options?: Gallery3DEnginePrepareOptions
  ): Promise<boolean> {
    this.dispose();

    const resolved3DId: Gallery3DTemplateId = templateId.startsWith('M')
      ? 'A1_infinite_tunnel'
      : (templateId as Gallery3DTemplateId);
    this.templateId = resolved3DId;
    this.config = { ...config };
    this.width = Math.max(32, Math.round(width));
    this.height = Math.max(32, Math.round(height));

    try {
      const shared = options?.sharedHost;
      let renderer: THREE.WebGLRenderer;
      let canvas: HTMLCanvasElement;
      let maxAnisotropy = 4;

      if (shared) {
        renderer = shared.renderer;
        canvas = shared.canvas;
        this.isSoftwareGl = shared.isSoftwareGl;
        maxAnisotropy = shared.maxAnisotropy;
        this.ownsRenderer = false;
      } else {
        this.isSoftwareGl = detectSoftwareWebGL();
        canvas = document.createElement('canvas');
        canvas.width = this.width;
        canvas.height = this.height;

        renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: !this.isSoftwareGl,
          alpha: true,
          premultipliedAlpha: false,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        const dpr =
          options?.pixelRatioOverride ??
          (this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        renderer.setPixelRatio(dpr);
        renderer.setSize(this.width, this.height, false);
        renderer.autoClear = false;
        maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
        this.ownsRenderer = true;
      }

      this.renderer = renderer;
      this.canvas = canvas;
      this.maxAnisotropy = maxAnisotropy;

      const bgMode = config.backgroundMode || 'environment';
      const isTransparentBg = bgMode === 'transparent';
      const isSolidBg = bgMode === 'solid';

      if (isTransparentBg) {
        renderer.setClearColor(0x000000, 0);
      } else {
        renderer.setClearColor(config.backgroundColor, 1);
      }

      if (bgMode === 'environment') {
        // Backdrop full-screen quad scene (custom GLSL radial lighting + blur softness)
        const backdropScene = new THREE.Scene();
        const backdropCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const backdropGeo = new THREE.PlaneGeometry(2, 2);
        const backdropMat = createAtmosphericBackdropMaterial(
          config.backgroundColor,
          config.lightColor,
          config.glowLevel,
          config.backgroundBlur
        );
        backdropScene.add(new THREE.Mesh(backdropGeo, backdropMat));
        this.geometries.push(backdropGeo);
        this.materials.push(backdropMat);
        this.backdropScene = backdropScene;
        this.backdropCamera = backdropCam;
        this.backdropMat = backdropMat;
      } else {
        this.backdropScene = null;
        this.backdropCamera = null;
        this.backdropMat = null;
      }

      // Main 3D Scene
      const scene = new THREE.Scene();
      if (!isTransparentBg && !isSolidBg) {
        const fogDensity =
          0.006 +
          config.backgroundBlur * 0.022 +
          (resolved3DId === 'A1_infinite_tunnel' || resolved3DId === 'C3_floating_universe'
            ? 0.008
            : 0.002);
        scene.fog = new THREE.FogExp2(config.backgroundColor, fogDensity);
      } else {
        scene.fog = null;
      }

      if (shared) {
        scene.environment = shared.envTexture;
        this.ownsEnv = false;
      } else {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        roomEnv.dispose();
        pmrem.dispose();
        this.envRT = envRT;
        this.ownsEnv = true;
      }

      // Build deterministic choreography & textures with exact canvas size for Adaptive Composition
      const resolvedCfg: Gallery3DConfig = { ...config, activeTemplateId: resolved3DId };
      this.config = resolvedCfg;
      this.plan = buildChoreographyPlan(resolved3DId, photos, resolvedCfg, this.width, this.height);

      const camera = new THREE.PerspectiveCamera(
        this.plan.fovDeg,
        this.width / Math.max(1, this.height),
        0.1,
        180
      );

      // 3-Point Studio Lighting Rig calibrated with lightColor & lightIntensity
      const lightIntensity = Math.max(0.3, Math.min(2.5, config.lightIntensity));
      const hemi = new THREE.HemisphereLight('#E4EEFF', '#121016', 0.85 * lightIntensity);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(config.lightColor, 1.55 * lightIntensity);
      keyLight.position.set(5, 8, 7);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(config.lightColor, 0.9 * lightIntensity);
      rimLight.position.set(-6, 4, -8);
      scene.add(rimLight);

      // Dynamic spotlight for gallery focus (Exhibition Room, Corporate Wall, Orbit)
      const spotTarget = new THREE.Object3D();
      scene.add(spotTarget);
      const spotLight = new THREE.SpotLight(
        config.lightColor,
        3.2 * lightIntensity,
        32,
        Math.PI / 5,
        0.65,
        1.2
      );
      spotLight.position.set(0, 6, 4);
      spotLight.target = spotTarget;
      scene.add(spotLight);
      this.spotLight = spotLight;
      this.spotTarget = spotTarget;

      // Build textures with activeTemplateId locked
      this.textureEntries = await buildPhotoTextures(photos, resolvedCfg, maxAnisotropy, {
        highRes: options?.highResTextures,
        maxSideOverride: options?.maxTextureSideOverride,
        forExport: options?.forExport,
      });

      // Build camera splines
      const posPoints = this.plan.cameraTrack.map((k) => k.pos);
      const lookPoints = this.plan.cameraTrack.map((k) => k.lookAt);
      this.camPosCurve = new THREE.CatmullRomCurve3(posPoints, false, 'catmullrom', 0.45);
      this.camLookCurve = new THREE.CatmullRomCurve3(lookPoints, false, 'catmullrom', 0.45);

      // Build template-specific 3D stage architecture
      this.buildTemplateEnvironment(scene, resolved3DId, config, this.plan);

      // Build photo card nodes with exact aspect-ratio preserving geometries
      this.buildPhotoMeshes(scene, resolved3DId, config, this.plan);

      // Build GLSL dust/bokeh particles
      if (config.particleDensity > 0.04) {
        this.buildParticles(scene, resolved3DId, config, this.plan, renderer.getPixelRatio());
      }

      this.scene = scene;
      this.camera = camera;

      // Build 3D Text & 3D Logo scene objects (await font + logo decode before frame 0)
      await this.rebuildBrandMeshes(config);

      // Warm up shaders on hardware WebGL
      if (!this.isSoftwareGl && !shared) {
        renderer.compile(scene, camera);
      }

      return true;
    } catch {
      this.dispose();
      return false;
    }
  }

  private buildTemplateEnvironment(
    scene: THREE.Scene,
    templateId: Gallery3DTemplateId,
    config: Gallery3DConfig,
    plan: Gallery3DChoreographyPlan
  ): void {
    const bgMode = config.backgroundMode || 'environment';
    const isTransparentBg = bgMode === 'transparent';
    const isSolidBg = bgMode === 'solid';

    // In Transparent Mode, omit opaque floors, architectural walls, and dark room slabs
    // so only 3D photo panels, brand plaques, and tasteful floating light motifs remain on alpha=0.
    const bgCol = new THREE.Color(config.backgroundColor);
    const floorCol = bgCol.clone().lerp(new THREE.Color('#1E2430'), 0.28);
    const accentCol = new THREE.Color(config.lightColor);
    const refl = clamp01(config.reflectionLevel / 1.2);
    const adaptive = plan.adaptive;
    const isWideBanner = adaptive.layoutGroup === 'wide_banner';
    const isVerticalGroup =
      adaptive.layoutGroup === 'vertical_banner' || adaptive.layoutGroup === 'portrait';

    if (
      !isTransparentBg &&
      !isSolidBg &&
      templateId !== 'C1_spiral_universe' &&
      templateId !== 'C3_floating_universe'
    ) {
      const floorGeo = new THREE.PlaneGeometry(160, 200);
      const floorMat = new THREE.MeshStandardMaterial({
        color: floorCol,
        roughness: 0.75 - refl * 0.58,
        metalness: 0.15 + refl * 0.65,
        transparent: true,
        opacity: 0.72 + refl * 0.22,
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y =
        templateId === 'B1_corporate_wall' || templateId === 'C2_dynamic_grid'
          ? isWideBanner
            ? -2.8
            : -4.2
          : isWideBanner
          ? -1.42
          : -1.95;
      scene.add(floor);
      this.geometries.push(floorGeo);
      this.materials.push(floorMat);
    }

    if (templateId === 'A1_infinite_tunnel') {
      const maxDepth = Math.max(24, plan.nodes.length * 4.0 * config.spaceDepth);
      const railX = isWideBanner ? 2.2 : isVerticalGroup ? 0.95 : 1.35;
      const floorY = isWideBanner ? -1.38 : -1.91;

      const railGeo = new THREE.BoxGeometry(0.06, 0.03, maxDepth + 16);
      const railMat = new THREE.MeshStandardMaterial({
        color: accentCol,
        emissive: accentCol,
        emissiveIntensity: 0.55 + config.glowLevel * 0.6,
        roughness: 0.25,
        metalness: 0.85,
      });
      const leftRail = new THREE.Mesh(railGeo, railMat);
      leftRail.position.set(-railX, floorY, -maxDepth * 0.45);
      const rightRail = new THREE.Mesh(railGeo, railMat);
      rightRail.position.set(railX, floorY, -maxDepth * 0.45);
      scene.add(leftRail, rightRail);
      this.geometries.push(railGeo);
      this.materials.push(railMat);

      if (!isTransparentBg) {
        const archGeo = new THREE.TorusGeometry(4.4, 0.032, 8, 48, Math.PI);
        const archMat = new THREE.MeshStandardMaterial({
          color: '#2A3140',
          metalness: 0.85,
          roughness: 0.28,
          emissive: accentCol,
          emissiveIntensity: 0.14 * config.glowLevel,
        });
        this.geometries.push(archGeo);
        this.materials.push(archMat);
        const archCount = Math.min(18, Math.max(6, Math.ceil(maxDepth / 4.5)));
        for (let a = 0; a < archCount; a += 1) {
          const arch = new THREE.Mesh(archGeo, archMat);
          arch.scale.set(
            adaptive.architectureWidthScale,
            adaptive.architectureHeightScale,
            1
          );
          arch.position.set(0, isWideBanner ? -1.1 : -1.5, -a * (maxDepth / archCount));
          scene.add(arch);
        }
      }

      const pulseGeo = new THREE.BoxGeometry(0.11, 0.05, 1.35);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: accentCol,
        transparent: true,
        opacity: 0.88,
      });
      this.geometries.push(pulseGeo);
      this.materials.push(pulseMat);
      for (let p = 0; p < 6; p += 1) {
        const mL = new THREE.Mesh(pulseGeo, pulseMat);
        mL.position.set(-railX, floorY + 0.02, -p * 5);
        const mR = new THREE.Mesh(pulseGeo, pulseMat);
        mR.position.set(railX, floorY + 0.02, -p * 5 - 2.5);
        scene.add(mL, mR);
        this.runnerLights.push(mL, mR);
      }
    } else if (templateId === 'A2_orbit_cinematic') {
      const ringR = 4.3 * config.photoSpacing;
      const ringGeo = new THREE.TorusGeometry(ringR, 0.035, 12, 120);
      const ringMat = new THREE.MeshStandardMaterial({
        color: accentCol,
        emissive: accentCol,
        emissiveIntensity: 0.35 + config.glowLevel * 0.4,
        metalness: 0.9,
        roughness: 0.2,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.scale.set(
        isWideBanner ? 1.38 : isVerticalGroup ? 0.82 : 1,
        isWideBanner ? 0.78 : isVerticalGroup ? 0.92 : 1,
        1
      );
      ring.position.y = isWideBanner ? -1.38 : -1.88;
      scene.add(ring);
      this.geometries.push(ringGeo);
      this.materials.push(ringMat);

      if (!isTransparentBg && !isWideBanner) {
        const pedGeo = new THREE.CylinderGeometry(1.15, 1.35, 0.35, 48);
        const pedMat = new THREE.MeshStandardMaterial({
          color: '#191D26',
          metalness: 0.72,
          roughness: 0.28,
        });
        const ped = new THREE.Mesh(pedGeo, pedMat);
        ped.position.set(0, -1.75, 0);
        scene.add(ped);
        this.geometries.push(pedGeo);
        this.materials.push(pedMat);
      }
    } else if (templateId === 'B1_corporate_wall') {
      if (!isTransparentBg && !isSolidBg) {
        let maxSpanX = 16;
        let maxSpanY = 10;
        for (const nd of plan.nodes) {
          maxSpanX = Math.max(maxSpanX, Math.abs(nd.basePos.x) * 2.4 + 14);
          maxSpanY = Math.max(maxSpanY, Math.abs(nd.basePos.y) * 2.4 + 10);
        }
        const wallGeo = new THREE.PlaneGeometry(Math.max(80, maxSpanX * 2), Math.max(32, maxSpanY * 2));
        const wallMat = new THREE.MeshStandardMaterial({
          color: bgCol.clone().lerp(new THREE.Color('#222834'), 0.38),
          roughness: 0.82,
          metalness: 0.12,
        });
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.set(0, 1.5, -0.45);
        scene.add(wall);
        this.geometries.push(wallGeo);
        this.materials.push(wallMat);
      }
    } else if (templateId === 'B2_exhibition_room') {
      if (!isTransparentBg && !isSolidBg) {
        const bayAngles = isWideBanner
          ? [-Math.PI * 0.44, -Math.PI * 0.15, Math.PI * 0.15, Math.PI * 0.44]
          : isVerticalGroup
          ? [-Math.PI * 0.3, -Math.PI * 0.1, Math.PI * 0.1, Math.PI * 0.3]
          : [-Math.PI * 0.42, -Math.PI * 0.14, Math.PI * 0.14, Math.PI * 0.42];
        const bayRadius =
          (6.4 + Math.min(3.5, plan.nodes.length * 0.15)) *
          config.photoSpacing *
          config.spaceDepth *
          (isWideBanner ? 1.15 : isVerticalGroup ? 0.88 : 1.0);
        const panelW = (isWideBanner ? 8.2 : isVerticalGroup ? 4.8 : 7.2) * adaptive.cardScaleFactor;
        const panelH = (isWideBanner ? 4.0 : 5.8) * adaptive.cardScaleFactor;
        const panelGeo = new THREE.BoxGeometry(panelW, panelH, 0.22);
        const trimGeo = new THREE.BoxGeometry(panelW + 0.12, 0.08, 0.28);
        const panelMat = new THREE.MeshStandardMaterial({
          color: bgCol.clone().lerp(new THREE.Color('#242A36'), 0.42),
          roughness: 0.78,
          metalness: 0.15,
        });
        const trimMat = new THREE.MeshStandardMaterial({
          color: accentCol,
          metalness: 0.85,
          roughness: 0.25,
          emissive: accentCol,
          emissiveIntensity: 0.2 * config.glowLevel,
        });
        this.geometries.push(panelGeo, trimGeo);
        this.materials.push(panelMat, trimMat);

        bayAngles.forEach((yaw) => {
          const dist = bayRadius * 0.88 + 0.38;
          const g = new THREE.Group();
          g.position.set(Math.sin(yaw) * dist, isWideBanner ? 0.25 : 0.65, -Math.cos(yaw) * dist);
          g.rotation.y = -yaw;
          const wallPanel = new THREE.Mesh(panelGeo, panelMat);
          const topTrim = new THREE.Mesh(trimGeo, trimMat);
          topTrim.position.y = panelH * 0.5;
          g.add(wallPanel, topTrim);
          scene.add(g);
        });
      }
    } else if (templateId === 'B3_corporate_journey') {
      const clusterCount = Math.max(1, Math.ceil(plan.nodes.length / (plan.nodes.length <= 6 ? 2 : 3)));
      const stepZ = (isWideBanner ? 4.4 : 6.2) * config.photoSpacing * config.spaceDepth;
      const curveAmpX = isWideBanner ? 4.2 : isVerticalGroup ? 1.15 : 2.4;
      const pts: THREE.Vector3[] = [];
      for (let c = 0; c < clusterCount; c += 1) {
        pts.push(
          new THREE.Vector3(
            Math.sin(c * 1.15) * curveAmpX * config.photoSpacing,
            isWideBanner ? -1.35 : -1.88,
            -c * stepZ
          )
        );
      }
      if (pts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.045, 8, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: accentCol,
          emissive: accentCol,
          emissiveIntensity: 0.55 + config.glowLevel * 0.45,
          roughness: 0.25,
          metalness: 0.8,
        });
        scene.add(new THREE.Mesh(tubeGeo, tubeMat));
        this.geometries.push(tubeGeo);
        this.materials.push(tubeMat);
      }
    } else if (templateId === 'C1_spiral_universe') {
      const heightSpan =
        (5.8 + Math.min(6.0, plan.nodes.length * 0.42)) *
        config.spaceDepth *
        (isWideBanner ? 0.42 : isVerticalGroup ? 1.25 : 1.0);
      const coreGeo = new THREE.CylinderGeometry(0.05, 0.05, heightSpan + 3, 16);
      const coreMat = new THREE.MeshStandardMaterial({
        color: accentCol,
        emissive: accentCol,
        emissiveIntensity: 0.65 * config.glowLevel,
        transparent: true,
        opacity: 0.65,
      });
      scene.add(new THREE.Mesh(coreGeo, coreMat));
      this.geometries.push(coreGeo);
      this.materials.push(coreMat);

      if (plan.nodes.length >= 3) {
        const curve = new THREE.CatmullRomCurve3(plan.nodes.map((nd) => nd.basePos));
        const helixGeo = new THREE.TubeGeometry(curve, 96, 0.024, 6, false);
        const helixMat = new THREE.MeshBasicMaterial({
          color: accentCol,
          transparent: true,
          opacity: 0.35 + config.glowLevel * 0.25,
        });
        scene.add(new THREE.Mesh(helixGeo, helixMat));
        this.geometries.push(helixGeo);
        this.materials.push(helixMat);
      }
    }
  }

  private buildPhotoMeshes(
    scene: THREE.Scene,
    templateId: Gallery3DTemplateId,
    config: Gallery3DConfig,
    plan: Gallery3DChoreographyPlan
  ): void {
    const isCorporate = templateId.startsWith('B');
    const bezelColor = isCorporate ? '#D9DCE3' : config.lightColor;

    for (const node of plan.nodes) {
      const texEntry = this.textureEntries.get(node.photoId);
      const tex = texEntry?.texture ?? null;

      // Exact aspect-ratio preserving PlaneGeometry! Zero stretching or distortion.
      const photoGeo = new THREE.PlaneGeometry(node.baseWidth, node.baseHeight);
      const bezelGeo = new THREE.BoxGeometry(
        node.baseWidth + 0.09,
        node.baseHeight + 0.09,
        0.045
      );
      const haloGeo = new THREE.PlaneGeometry(node.baseWidth + 0.48, node.baseHeight + 0.48);
      this.geometries.push(photoGeo, bezelGeo, haloGeo);

      const frameMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(bezelColor),
        metalness: isCorporate ? 0.62 : 0.85,
        roughness: isCorporate ? 0.34 : 0.22,
        transparent: true,
        opacity: 1,
      });

      const photoMat = new THREE.MeshBasicMaterial({
        map: tex,
        color: new THREE.Color('#FFFFFF'),
        transparent: true,
        opacity: 1,
        toneMapped: false,
        fog: false,
      });

      const isTransparentBg = config.backgroundMode === 'transparent';
      const haloMat = createFocusHaloMaterial(config.lightColor, isTransparentBg);
      this.materials.push(frameMat, photoMat, haloMat);

      const pivot = new THREE.Group();
      const bezelMesh = new THREE.Mesh(bezelGeo, frameMat);
      const frontPhoto = new THREE.Mesh(photoGeo, photoMat);
      frontPhoto.position.z = 0.025;
      const backPhoto = new THREE.Mesh(photoGeo, photoMat);
      backPhoto.rotation.y = Math.PI;
      backPhoto.position.z = -0.025;

      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.z = -0.04;

      pivot.add(bezelMesh, frontPhoto, backPhoto, haloMesh);

      // Grounded reflection card for sleek showcase templates when reflectionLevel > 0.08
      let reflectionMat: THREE.MeshBasicMaterial | null = null;
      let reflMesh: THREE.Mesh | null = null;
      if (
        !isTransparentBg &&
        config.reflectionLevel > 0.08 &&
        (templateId === 'A1_infinite_tunnel' ||
          templateId === 'A2_orbit_cinematic' ||
          templateId === 'B2_exhibition_room' ||
          templateId === 'B3_corporate_journey')
      ) {
        reflectionMat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 0.16 * config.reflectionLevel,
          depthWrite: false,
        });
        this.materials.push(reflectionMat);
        reflMesh = new THREE.Mesh(photoGeo, reflectionMat);
        reflMesh.scale.y = -1;
        reflMesh.position.set(0, -node.baseHeight - 0.14, 0.025);
        pivot.add(reflMesh);
      }

      pivot.position.copy(node.basePos);
      pivot.rotation.copy(node.baseRot);
      scene.add(pivot);

      this.photoObjects.push({
        plan: node,
        pivot,
        bezelMesh,
        frontPhoto,
        backPhoto,
        haloMesh,
        reflMesh,
        frameMat,
        photoMat,
        haloMat,
        reflectionMat,
      });
    }
  }

  private buildParticles(
    scene: THREE.Scene,
    templateId: Gallery3DTemplateId,
    config: Gallery3DConfig,
    plan: Gallery3DChoreographyPlan,
    pixelRatio: number
  ): void {
    const baseCount = templateId.startsWith('B') ? 75 : 220;
    const count = Math.max(20, Math.round(baseCount * config.particleDensity));
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const phases = new Float32Array(count);

    // Compute spatial bounds from nodes so particles fill the entire camera journey
    let minZ = -18;
    let maxZ = 6;
    let spreadX = 12;
    let spreadY = 7;
    for (const nd of plan.nodes) {
      if (nd.basePos.z < minZ) minZ = nd.basePos.z - 6;
      if (nd.basePos.z > maxZ) maxZ = nd.basePos.z + 6;
      spreadX = Math.max(spreadX, Math.abs(nd.basePos.x) + 6);
      spreadY = Math.max(spreadY, Math.abs(nd.basePos.y) + 5);
    }

    // Deterministic seeded PRNG
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (rand() - 0.5) * spreadX * 2.1;
      positions[i * 3 + 1] = (rand() - 0.35) * spreadY * 1.8;
      positions[i * 3 + 2] = minZ + rand() * (maxZ - minZ);
      scales[i] = 0.7 + rand() * 2.1;
      phases[i] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.geometries.push(geo);

    const isTransparentBg = config.backgroundMode === 'transparent';
    const mat = createLightParticlesMaterial(
      config.lightColor,
      config.glowLevel,
      isTransparentBg
    );
    mat.uniforms.uPixelRatio.value = pixelRatio;
    this.materials.push(mat);
    this.particlesMat = mat;

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);
  }

  private disposeBrandMeshes(): void {
    if (this.textBundle) {
      this.scene?.remove(this.textBundle.pivot);
      for (const g of this.textBundle.geometries) g.dispose();
      for (const m of this.textBundle.materials) m.dispose();
      this.textBundle = null;
    }
    if (this.logoBundle) {
      this.scene?.remove(this.logoBundle.pivot);
      for (const g of this.logoBundle.geometries) g.dispose();
      for (const m of this.logoBundle.materials) m.dispose();
      this.logoBundle = null;
    }
    if (this.textTexRes) {
      this.textTexRes.dispose();
      this.textTexRes = null;
    }
    if (this.logoTexRes) {
      this.logoTexRes.dispose();
      this.logoTexRes = null;
    }
  }

  private async rebuildBrandMeshes(config: Gallery3DConfig): Promise<void> {
    if (!this.scene) return;
    const seq = ++this.brandRefreshSeq;

    await ensureFontReadyForCanvas(config.textFontFamily);
    if (seq !== this.brandRefreshSeq || !this.scene) return;

    if (this.cachedLogoUrl !== config.logoSourceUrl) {
      const nextImg = await loadLogoImage(config.logoSourceUrl);
      if (seq !== this.brandRefreshSeq || !this.scene) {
        if (nextImg && 'close' in nextImg && typeof nextImg.close === 'function') {
          nextImg.close();
        }
        return;
      }
      if (
        this.cachedLogoImg &&
        'close' in this.cachedLogoImg &&
        typeof this.cachedLogoImg.close === 'function'
      ) {
        this.cachedLogoImg.close();
      }
      this.cachedLogoImg = nextImg;
      this.cachedLogoUrl = config.logoSourceUrl;
    }

    this.disposeBrandMeshes();

    const accentColor = config.textAccentColor || config.lightColor || '#D4A359';

    // 1. Build 3D Text Plaque Group
    const textRes = createTextPlaqueTexture(config, this.maxAnisotropy);
    this.textTexRes = textRes;

    const textPivot = new THREE.Group();
    textPivot.rotation.order = 'YXZ';
    textPivot.renderOrder = 6;
    const textGeos: THREE.BufferGeometry[] = [];
    const textMats: THREE.Material[] = [];

    const textPlaneGeo = new THREE.PlaneGeometry(textRes.planeWidth, textRes.planeHeight);
    const textHaloGeo = new THREE.PlaneGeometry(textRes.planeWidth + 0.55, textRes.planeHeight + 0.45);
    textGeos.push(textPlaneGeo, textHaloGeo);

    const textFaceMat = new THREE.MeshBasicMaterial({
      map: textRes.texture,
      transparent: true,
      opacity: 1,
      toneMapped: false,
      fog: false,
      depthWrite: false,
    });
    const isTransparentBg = config.backgroundMode === 'transparent';
    const textHaloMat = createFocusHaloMaterial(accentColor, isTransparentBg);
    textMats.push(textFaceMat, textHaloMat);

    const textFront = new THREE.Mesh(textPlaneGeo, textFaceMat);
    textFront.position.z = textRes.hasBackingPlate ? 0.025 : 0.004;
    textFront.renderOrder = 6;
    const textBack = new THREE.Mesh(textPlaneGeo, textFaceMat);
    textBack.rotation.y = Math.PI;
    textBack.position.z = textRes.hasBackingPlate ? -0.025 : -0.004;
    textBack.renderOrder = 6;

    const textHalo = new THREE.Mesh(textHaloGeo, textHaloMat);
    textHalo.position.z = -0.04;
    textHalo.renderOrder = 5;

    let textChassisMat: THREE.MeshStandardMaterial | null = null;
    if (textRes.hasBackingPlate) {
      const chassisGeo = new THREE.BoxGeometry(
        textRes.planeWidth * 0.91,
        textRes.planeHeight * 0.77,
        0.036
      );
      textChassisMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentColor),
        metalness: 0.85,
        roughness: 0.25,
        transparent: true,
        opacity: 0.85,
      });
      textGeos.push(chassisGeo);
      textMats.push(textChassisMat);
      const chassisMesh = new THREE.Mesh(chassisGeo, textChassisMat);
      textPivot.add(chassisMesh);
    }

    textPivot.add(textFront, textBack, textHalo);
    textPivot.visible = false;
    this.scene.add(textPivot);

    this.textBundle = {
      pivot: textPivot,
      faceMat: textFaceMat,
      chassisMat: textChassisMat,
      haloMat: textHaloMat,
      geometries: textGeos,
      materials: textMats,
      hasContent: textRes.hasContent,
    };

    // 2. Build 3D Logo Badge Group
    const logoRes = createLogoBadgeTexture(this.cachedLogoImg, config, this.maxAnisotropy);
    this.logoTexRes = logoRes;

    const logoPivot = new THREE.Group();
    logoPivot.rotation.order = 'YXZ';
    logoPivot.renderOrder = 7;
    const logoGeos: THREE.BufferGeometry[] = [];
    const logoMats: THREE.Material[] = [];

    const logoPlaneGeo = new THREE.PlaneGeometry(logoRes.planeWidth, logoRes.planeHeight);
    const logoHaloGeo = new THREE.PlaneGeometry(logoRes.planeWidth + 0.45, logoRes.planeHeight + 0.45);
    logoGeos.push(logoPlaneGeo, logoHaloGeo);

    const logoFaceMat = new THREE.MeshBasicMaterial({
      map: logoRes.texture,
      transparent: true,
      opacity: 1,
      toneMapped: false,
      fog: false,
      depthWrite: false,
    });
    const logoHaloMat = createFocusHaloMaterial(accentColor, isTransparentBg);
    logoMats.push(logoFaceMat, logoHaloMat);

    const hasChassis = logoRes.isCircularMedallion || logoRes.hasGoldPlaque;
    const logoFront = new THREE.Mesh(logoPlaneGeo, logoFaceMat);
    logoFront.position.z = hasChassis ? 0.028 : 0.004;
    logoFront.renderOrder = 7;
    const logoBack = new THREE.Mesh(logoPlaneGeo, logoFaceMat);
    logoBack.rotation.y = Math.PI;
    logoBack.position.z = hasChassis ? -0.028 : -0.004;
    logoBack.renderOrder = 7;

    const logoHalo = new THREE.Mesh(logoHaloGeo, logoHaloMat);
    logoHalo.position.z = -0.042;
    logoHalo.renderOrder = 5;

    let logoChassisMat: THREE.MeshStandardMaterial | null = null;
    if (logoRes.isCircularMedallion) {
      const coinR = logoRes.planeWidth * 0.445;
      const coinGeo = new THREE.CylinderGeometry(coinR, coinR, 0.042, 48);
      logoChassisMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentColor),
        metalness: 0.9,
        roughness: 0.22,
        transparent: true,
        opacity: 0.9,
      });
      logoGeos.push(coinGeo);
      logoMats.push(logoChassisMat);
      const coinMesh = new THREE.Mesh(coinGeo, logoChassisMat);
      coinMesh.rotation.x = Math.PI / 2;
      logoPivot.add(coinMesh);
    } else if (logoRes.hasGoldPlaque) {
      const plaqueGeo = new THREE.BoxGeometry(
        logoRes.planeWidth * 0.91,
        logoRes.planeHeight * 0.91,
        0.042
      );
      logoChassisMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentColor),
        metalness: 0.88,
        roughness: 0.24,
        transparent: true,
        opacity: 0.92,
      });
      logoGeos.push(plaqueGeo);
      logoMats.push(logoChassisMat);
      const plaqueMesh = new THREE.Mesh(plaqueGeo, logoChassisMat);
      logoPivot.add(plaqueMesh);
    }

    logoPivot.add(logoFront, logoBack, logoHalo);
    logoPivot.visible = false;
    this.scene.add(logoPivot);

    this.logoBundle = {
      pivot: logoPivot,
      faceMat: logoFaceMat,
      chassisMat: logoChassisMat,
      haloMat: logoHaloMat,
      geometries: logoGeos,
      materials: logoMats,
      hasContent: true,
    };
  }

  updateOverlayConfig(nextConfig: Gallery3DConfig): void {
    this.config = { ...nextConfig };
  }

  async refreshBrandTextures(nextConfig: Gallery3DConfig): Promise<void> {
    this.config = { ...nextConfig };
    if (!this.scene) return;
    await this.rebuildBrandMeshes(this.config);
  }

  async prepareFrameForExport(timeSec: number): Promise<void> {
    if (this.textureEntries.size === 0) return;
    const tasks: Array<Promise<void>> = [];
    for (const entry of this.textureEntries.values()) {
      if (entry.isVideo && entry.seekAndDrawExact) {
        tasks.push(entry.seekAndDrawExact(timeSec));
      }
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  getPhotoPresentationWindow(photoId: string): PhotoPresentationWindow | null {
    if (!this.plan) return null;
    const node = this.plan.nodes.find((nd) => nd.photoId === photoId) ?? this.plan.nodes[0];
    if (!node) return null;
    const dur = Math.max(4, this.plan.durationSec);
    return {
      photoId: node.photoId,
      focusTimeSec: clamp01(node.focusCenter) * dur,
      startTimeSec: clamp01(node.enterStart) * dur,
      endTimeSec: clamp01(Math.min(1, node.focusCenter + node.focusHalfSpan)) * dur,
    };
  }

  async updateSinglePhotoFraming(
    photo: Gallery3DUploadedPhoto,
    nextConfig: Gallery3DConfig
  ): Promise<void> {
    if (!this.scene || !this.plan) return;
    const resolvedCfg: Gallery3DConfig = { ...nextConfig, activeTemplateId: this.templateId };
    this.config = resolvedCfg;

    const matchingObjects = this.photoObjects.filter((o) => o.plan.photoId === photo.id);
    if (matchingObjects.length === 0) return;

    const idx = matchingObjects[0].plan.index;
    const newEntry = await buildSinglePhotoTextureEntry(
      photo,
      idx,
      resolvedCfg,
      this.maxAnisotropy,
      { highRes: false, forExport: false }
    );
    const prevEntry = this.textureEntries.get(photo.id);
    this.textureEntries.set(photo.id, newEntry);
    if (prevEntry) {
      try {
        prevEntry.dispose();
      } catch {
        // ignore
      }
    }

    const nextAspect = resolveEffectiveCardAspect(photo, resolvedCfg, this.templateId);
    for (const obj of matchingObjects) {
      obj.photoMat.map = newEntry.texture;
      obj.photoMat.needsUpdate = true;
      if (obj.reflectionMat) {
        obj.reflectionMat.map = newEntry.texture;
        obj.reflectionMat.needsUpdate = true;
      }

      if (Math.abs(nextAspect - obj.plan.aspect) > 0.012) {
        const area = obj.plan.baseWidth * obj.plan.baseHeight;
        const newW = Math.sqrt(area * nextAspect);
        const newH = newW / nextAspect;
        const photoGeo = new THREE.PlaneGeometry(newW, newH);
        const bezelGeo = new THREE.BoxGeometry(newW + 0.09, newH + 0.09, 0.045);
        const haloGeo = new THREE.PlaneGeometry(newW + 0.48, newH + 0.48);
        this.geometries.push(photoGeo, bezelGeo, haloGeo);

        obj.frontPhoto.geometry = photoGeo;
        obj.backPhoto.geometry = photoGeo;
        obj.bezelMesh.geometry = bezelGeo;
        obj.haloMesh.geometry = haloGeo;
        if (obj.reflMesh) {
          obj.reflMesh.geometry = photoGeo;
          obj.reflMesh.position.set(0, -newH - 0.14, 0.025);
        }

        obj.plan.baseWidth = newW;
        obj.plan.baseHeight = newH;
        obj.plan.aspect = nextAspect;
      }
    }
  }

  renderAtTimeWithInspection(
    timeSec: number,
    yawDeg: number,
    pitchDeg: number,
    zoomOffset: number
  ): void {
    this.renderAtTimeInternal(timeSec, false, true, {
      yawDeg,
      pitchDeg,
      zoomOffset,
    });
  }

  renderAtTime(timeSec: number, isPlaying = false, forceSeek = false): void {
    this.renderAtTimeInternal(timeSec, isPlaying, forceSeek);
  }

  private renderAtTimeInternal(
    timeSec: number,
    isPlaying: boolean,
    forceSeek: boolean,
    inspection?: { yawDeg: number; pitchDeg: number; zoomOffset: number }
  ): void {
    if (
      !this.renderer ||
      !this.scene ||
      !this.camera ||
      !this.plan ||
      !this.config ||
      !this.camPosCurve ||
      !this.camLookCurve
    ) {
      return;
    }

    for (const entry of this.textureEntries.values()) {
      if (entry.isVideo && entry.syncLive) {
        entry.syncLive(timeSec, isPlaying, forceSeek);
      }
    }

    const dur = Math.max(4, this.plan.durationSec);
    const speed = Math.max(0.5, Math.min(2.0, this.config.motionSpeed));
    // Maintain continuous progression within [0..1] while speed scales feel & secondary drift
    const norm = clamp01(timeSec / dur);
    const motionTime = timeSec * speed;

    if (this.backdropMat) {
      this.backdropMat.uniforms.uTime.value = motionTime;
    }
    if (this.particlesMat) {
      this.particlesMat.uniforms.uTime.value = motionTime;
    }

    // Evaluate smooth continuous camera path
    const camT = easeInOutCubic(norm * 0.12) * 0.08 + norm * 0.92;
    this.camPosCurve.getPointAt(clamp01(camT), this._camPos);
    this.camLookCurve.getPointAt(clamp01(camT), this._camLook);

    if (inspection) {
      const offset = this._camPos.clone().sub(this._camLook);
      const yawRad = (inspection.yawDeg * Math.PI) / 180;
      const pitchRad = (inspection.pitchDeg * Math.PI) / 180;
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta += yawRad;
      sph.phi = clamp01((sph.phi + pitchRad) / Math.PI) * Math.PI;
      sph.phi = Math.max(0.18, Math.min(Math.PI - 0.18, sph.phi));
      sph.radius = Math.max(1.2, sph.radius / Math.max(0.5, Math.min(2.2, inspection.zoomOffset)));
      offset.setFromSpherical(sph);
      this._camPos.copy(this._camLook).add(offset);
    }

    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);

    // Subtle runner lights animation for A1 Tunnel
    if (this.runnerLights.length > 0) {
      const span = Math.max(24, this.plan.nodes.length * 4.0 * this.config.spaceDepth);
      for (let i = 0; i < this.runnerLights.length; i += 1) {
        const m = this.runnerLights[i];
        const baseZ = -((i * 4.5 + motionTime * 6.5) % span) + 4;
        m.position.z = baseZ;
      }
    }

    // Animate each photo node deterministically based on template choreography
    let bestFocusWeight = -1;
    let bestFocusNode: PhotoSceneObject | null = null;

    for (let i = 0; i < this.photoObjects.length; i += 1) {
      const obj = this.photoObjects[i];
      const p = obj.plan;
      const focusW = smoothBell(norm, p.focusCenter, p.focusHalfSpan);

      if (focusW > bestFocusWeight) {
        bestFocusWeight = focusW;
        bestFocusNode = obj;
      }

      const enterSpan = Math.max(0.04, p.enterEnd - p.enterStart);
      const enterP = easeOutCubic((norm - p.enterStart) / enterSpan);
      const heroBonus = p.isHero ? 0.08 : 0;

      // Default transform
      this._tmpVec.copy(p.basePos);
      let rx = p.baseRot.x;
      let ry = p.baseRot.y;
      let rz = p.baseRot.z;
      let s = 1.0;
      let alpha = 1.0;

      if (this.templateId === 'A1_infinite_tunnel') {
        // Approaching camera makes photo enlarge smoothly; passed photos shrink & fade out
        const dz = p.basePos.z - this._camPos.z; // negative when in front of camera
        const approachBoost = dz < 0 && dz > -7.5 ? smoothBell(-dz, 3.6, 3.8) * 0.16 : 0;
        const passedFade = dz > 0.35 ? clamp01(1 - (dz - 0.35) / 2.2) : 1;
        const passedScale = dz > 0.35 ? Math.max(0.55, 1 - (dz - 0.35) * 0.14) : 1;
        s = (0.94 + approachBoost + heroBonus) * passedScale * Math.max(0.01, enterP);
        alpha = passedFade * enterP;
      } else if (this.templateId === 'A2_orbit_cinematic') {
        // Focused photo turns slightly toward camera and glides slightly inward
        const finaleP = norm > 0.82 ? easeInOutCubic((norm - 0.82) / 0.18) : 0;
        if (p.isHero) {
          s = (0.98 + finaleP * 0.24) * enterP;
          ry = Math.sin(motionTime * 0.45) * 0.08 * (1 - finaleP);
          this._tmpVec.y += Math.sin(motionTime * 0.8) * 0.06 * (1 - finaleP);
        } else {
          // Gently step forward when focused
          const len = Math.hypot(p.basePos.x, p.basePos.y, p.basePos.z) || 1;
          const step = focusW * 0.72;
          this._tmpVec.x -= (p.basePos.x / len) * step;
          this._tmpVec.y -= (p.basePos.y / len) * step;
          this._tmpVec.z -= (p.basePos.z / len) * step;
          ry = p.baseRot.y + focusW * 0.12 * Math.sin(motionTime + i);
          s = (0.92 + focusW * 0.2) * (1 - finaleP * 0.12) * enterP;
          alpha = (1 - finaleP * 0.25) * enterP;
        }
      } else if (this.templateId === 'A3_floating_panels') {
        // Panels glide in from alternating sides/depths + gentle organic float
        const sideDir = i % 2 === 0 ? -1 : 1;
        const flyOffset = (1 - enterP) * 3.8;
        this._tmpVec.x += sideDir * flyOffset * (i % 3 === 0 ? 1 : 0.45);
        this._tmpVec.y += (i % 3 === 1 ? -1 : 0.35) * flyOffset * 0.55 + Math.sin(motionTime * 0.9 + i) * 0.08;
        this._tmpVec.z -= flyOffset * 0.8;
        ry += Math.sin(motionTime * 0.5 + i * 0.7) * 0.08;
        s = (0.94 + focusW * 0.16 + heroBonus) * Math.max(0.01, enterP);
        alpha = enterP;
      } else if (this.templateId === 'B1_corporate_wall') {
        // Crisp, authoritative wall: focused photo moves forward slightly and enlarges cleanly
        this._tmpVec.z += focusW * 0.58;
        s = (0.95 + focusW * 0.16 + heroBonus * 0.5) * Math.max(0.01, enterP);
        alpha = 0.75 + focusW * 0.25;
      } else if (this.templateId === 'B2_exhibition_room') {
        // Center hero photo of the active bay stands out under spotlight
        const bayHighlight = focusW * (p.isHero ? 0.32 : 0.1);
        const normalZ = Math.cos(p.baseRot.y);
        const normalX = -Math.sin(p.baseRot.y);
        this._tmpVec.x += normalX * bayHighlight;
        this._tmpVec.z += normalZ * bayHighlight;
        s = (0.96 + focusW * (p.isHero ? 0.14 : 0.06)) * Math.max(0.01, enterP);
        alpha = 0.82 + focusW * 0.18;
      } else if (this.templateId === 'B3_corporate_journey') {
        // Cluster lead enters first, secondary frames follow cleanly; finale pulls out to full panorama
        const scalePop = easeOutBack(enterP);
        this._tmpVec.y += (1 - enterP) * -0.9;
        this._tmpVec.z += focusW * 0.25;
        s = (0.95 + focusW * 0.12 + heroBonus * 0.5) * Math.max(0.01, scalePop);
        alpha = enterP;
      } else if (this.templateId === 'C1_spiral_universe') {
        // Gently breathe and turn toward camera along the spiral
        const finaleP = norm > 0.82 ? easeInOutCubic((norm - 0.82) / 0.18) : 0;
        const radLen = Math.hypot(p.basePos.x, p.basePos.z) || 1;
        this._tmpVec.x += (p.basePos.x / radLen) * focusW * 0.65;
        this._tmpVec.z += (p.basePos.z / radLen) * focusW * 0.65;
        this._tmpVec.y += Math.sin(motionTime * 1.1 + i * 0.6) * 0.12;
        ry += focusW * 0.18 * (1 - finaleP);
        s = (0.92 + focusW * 0.22 + heroBonus) * Math.max(0.01, enterP);
        alpha = enterP;
      } else if (this.templateId === 'C2_dynamic_grid') {
        // Kinetic split-and-converge bursts alternating with stable holds, finishing in aligned grid
        const burst1 = smoothBell(norm, 0.28, 0.16);
        const burst2 = smoothBell(norm, 0.6, 0.16);
        const kinetic = Math.max(burst1, burst2);
        const clusterDir = p.clusterIndex === 0 ? -1 : 1;
        this._tmpVec.x += clusterDir * kinetic * 0.72 + Math.sin(i + motionTime * 1.4) * kinetic * 0.18;
        this._tmpVec.y += Math.cos(i * 1.3 + motionTime * 1.2) * kinetic * 0.35;
        this._tmpVec.z += (i % 2 === 0 ? 1 : -1) * kinetic * 1.15 + focusW * 0.45;
        ry += kinetic * clusterDir * 0.32;
        rx += kinetic * (i % 2 === 0 ? 0.14 : -0.14);
        const finaleAlign = norm > 0.8 ? easeInOutCubic((norm - 0.8) / 0.2) : 0;
        s = (0.94 + focusW * 0.16 * (1 - finaleAlign)) * Math.max(0.01, enterP);
        alpha = enterP;
      } else {
        // C3_floating_universe: Organic drift & swift swoop toward camera, converging at finale
        const finaleP = norm > 0.82 ? easeInOutCubic((norm - 0.82) / 0.18) : 0;
        const driftX = Math.sin(motionTime * 0.85 + i * 1.1) * 0.32 * (1 - finaleP);
        const driftY = Math.cos(motionTime * 0.75 + i * 0.9) * 0.25 * (1 - finaleP);
        this._tmpVec.x += driftX;
        this._tmpVec.y += driftY;
        // Converge clusters cleanly toward center in final 18%
        if (finaleP > 0.001) {
          const ringAngle = (i / Math.max(1, this.photoObjects.length)) * Math.PI * 2;
          const convR = p.isHero ? 0 : 2.35 + (i % 2) * 0.9;
          const convX = Math.cos(ringAngle) * convR;
          const convY = Math.sin(ringAngle) * convR * 0.6 + 0.15;
          const convZ = p.isHero ? -1.4 : -2.6 - (i % 3) * 0.45;
          this._tmpVec.x = THREE.MathUtils.lerp(this._tmpVec.x, convX, finaleP);
          this._tmpVec.y = THREE.MathUtils.lerp(this._tmpVec.y, convY, finaleP);
          this._tmpVec.z = THREE.MathUtils.lerp(this._tmpVec.z, convZ, finaleP);
          ry = THREE.MathUtils.lerp(ry, 0, finaleP);
          rx = THREE.MathUtils.lerp(rx, 0, finaleP);
          rz = THREE.MathUtils.lerp(rz, 0, finaleP);
        } else {
          ry += Math.sin(motionTime * 0.5 + i) * 0.15;
        }
        s = (0.92 + focusW * 0.24 + (p.isHero ? 0.14 : 0)) * Math.max(0.01, enterP);
        alpha = enterP;
      }

      obj.pivot.position.copy(this._tmpVec);
      obj.pivot.rotation.set(rx, ry, rz);
      obj.pivot.scale.setScalar(s);
      obj.pivot.visible = alpha > 0.02;

      obj.photoMat.opacity = alpha;
      obj.frameMat.opacity = alpha;
      const brightness = Math.min(1.03, 0.88 + focusW * 0.13 + (p.isHero ? 0.02 : 0));
      obj.photoMat.color.setRGB(brightness, brightness, brightness);
      obj.haloMat.uniforms.uIntensity.value =
        (focusW * 0.65 + (p.isHero ? 0.22 : 0)) * this.config.glowLevel * alpha;
      if (obj.reflectionMat) {
        obj.reflectionMat.opacity = 0.16 * this.config.reflectionLevel * alpha;
      }
    }

    // Track spotlight softly onto the most active photo
    if (this.spotLight && this.spotTarget && bestFocusNode) {
      this.spotTarget.position.copy(bestFocusNode.pivot.position);
      this.spotLight.position.set(
        this._camPos.x * 0.6,
        this._camPos.y + 4.8,
        this._camPos.z + 1.5
      );
    }

    // Evaluate & render 3D Text Plaque & 3D Logo Badge with per-template perspective
    if (this.textBundle) {
      if (!this.textBundle.hasContent) {
        this.textBundle.pivot.visible = false;
      } else {
        evaluateBrand3DPose(
          'text',
          this.templateId,
          this.config,
          this.plan,
          this._camPos,
          this._camLook,
          norm,
          motionTime,
          this._textPose
        );
        this.textBundle.pivot.visible = this._textPose.visible;
        if (this._textPose.visible) {
          this.textBundle.pivot.position.copy(this._textPose.pos);
          this.textBundle.pivot.rotation.copy(this._textPose.rot);
          this.textBundle.pivot.scale.setScalar(this._textPose.scale);
          this.textBundle.faceMat.opacity = this._textPose.alpha;
          if (this.textBundle.chassisMat) {
            this.textBundle.chassisMat.opacity = this._textPose.alpha * 0.9;
          }
          this.textBundle.haloMat.uniforms.uIntensity.value = this._textPose.haloIntensity;
        }
      }
    }

    if (this.logoBundle) {
      evaluateBrand3DPose(
        'logo',
        this.templateId,
        this.config,
        this.plan,
        this._camPos,
        this._camLook,
        norm,
        motionTime,
        this._logoPose
      );
      this.logoBundle.pivot.visible = this._logoPose.visible;
      if (this._logoPose.visible) {
        this.logoBundle.pivot.position.copy(this._logoPose.pos);
        this.logoBundle.pivot.rotation.copy(this._logoPose.rot);
        this.logoBundle.pivot.scale.setScalar(this._logoPose.scale);
        this.logoBundle.faceMat.opacity = this._logoPose.alpha;
        if (this.logoBundle.chassisMat) {
          this.logoBundle.chassisMat.opacity = this._logoPose.alpha * 0.92;
        }
        this.logoBundle.haloMat.uniforms.uIntensity.value = this._logoPose.haloIntensity;
      }
    }

    this.renderer.clear();
    if (this.backdropScene && this.backdropCamera) {
      this.renderer.render(this.backdropScene, this.backdropCamera);
    }
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.brandRefreshSeq += 1;
    this.disposeBrandMeshes();
    if (
      this.cachedLogoImg &&
      'close' in this.cachedLogoImg &&
      typeof this.cachedLogoImg.close === 'function'
    ) {
      try {
        this.cachedLogoImg.close();
      } catch {
        // ignore
      }
    }
    this.cachedLogoImg = null;
    this.cachedLogoUrl = undefined;

    this.photoObjects.length = 0;
    this.runnerLights.length = 0;

    for (const entry of this.textureEntries.values()) {
      try {
        entry.dispose();
      } catch {
        // ignore
      }
    }
    this.textureEntries.clear();

    for (const geo of this.geometries) {
      try {
        geo.dispose();
      } catch {
        // ignore
      }
    }
    this.geometries.length = 0;

    for (const mat of this.materials) {
      try {
        mat.dispose();
      } catch {
        // ignore
      }
    }
    this.materials.length = 0;

    if (this.ownsEnv && this.envRT) {
      try {
        this.envRT.dispose();
      } catch {
        // ignore
      }
    }
    this.envRT = null;
    this.ownsEnv = true;

    if (this.ownsRenderer && this.renderer) {
      try {
        this.renderer.dispose();
      } catch {
        // ignore
      }
    }
    this.renderer = null;
    this.ownsRenderer = true;

    this.scene = null;
    this.camera = null;
    this.backdropScene = null;
    this.backdropCamera = null;
    this.backdropMat = null;
    this.particlesMat = null;
    this.spotLight = null;
    this.spotTarget = null;
    this.camPosCurve = null;
    this.camLookCurve = null;
    this.canvas = null;
    this.plan = null;
  }
}
