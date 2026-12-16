import type * as ThreeNamespace from 'three';
import { LoadedMotionAssets, MotionDecodedBitmap } from '../motionAssetAdapter';
import { MotionTemplateDefinition } from '../types';
import { applyEasing, clamp01, lerp } from './motionEasing';

type THREE_MODULE = typeof ThreeNamespace;

interface CardNode {
  pivot: ThreeNamespace.Group;
  frameMesh: ThreeNamespace.Mesh;
  photoMesh: ThreeNamespace.Mesh;
  backMesh?: ThreeNamespace.Mesh;
  reflectionMesh?: ThreeNamespace.Mesh;
  quads?: Array<{ mesh: ThreeNamespace.Mesh; ox: number; oy: number }>;
  pageGeo?: ThreeNamespace.BufferGeometry;
  basePagePos?: Float32Array;
  baseAngle: number;
  index: number;
}

export interface SharedWebglPreviewHost {
  THREE: THREE_MODULE;
  renderer: ThreeNamespace.WebGLRenderer;
  canvas: HTMLCanvasElement;
  envTexture: ThreeNamespace.Texture | null;
  width: number;
  height: number;
  isSoftware?: boolean;
}

export interface MotionRenderer3DPrepareOptions {
  sharedHost?: SharedWebglPreviewHost;
  textureSize?: [number, number];
}

export class MotionRenderer3D {
  private THREE: THREE_MODULE | null = null;
  private renderer: ThreeNamespace.WebGLRenderer | null = null;
  private scene: ThreeNamespace.Scene | null = null;
  private camera: ThreeNamespace.PerspectiveCamera | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private envRenderTarget: ThreeNamespace.WebGLRenderTarget | null = null;
  private ownsRenderer = true;
  private ownsEnv = true;
  private cardNodes: CardNode[] = [];
  private photoTextures: ThreeNamespace.Texture[] = [];
  private geometries: ThreeNamespace.BufferGeometry[] = [];
  private materials: ThreeNamespace.Material[] = [];
  private ringMesh: ThreeNamespace.Mesh | null = null;
  private ringMesh2: ThreeNamespace.Mesh | null = null;
  private floorMesh: ThreeNamespace.Mesh | null = null;
  private propGroup: ThreeNamespace.Group | null = null;
  private spotlightCone: ThreeNamespace.Mesh | null = null;
  private lookAtVec: ThreeNamespace.Vector3 | null = null;
  private isSupported = true;
  private width = 720;
  private height = 1280;
  private template: MotionTemplateDefinition | null = null;
  private transparentBg = false;

  get webglCanvas(): HTMLCanvasElement | null {
    return this.canvas;
  }

  get available(): boolean {
    return this.isSupported && this.renderer !== null;
  }

  async prepare(
    template: MotionTemplateDefinition,
    assets: LoadedMotionAssets,
    width: number,
    height: number,
    options?: MotionRenderer3DPrepareOptions
  ): Promise<boolean> {
    this.dispose();
    this.template = template;
    this.width = Math.max(16, Math.round(width));
    this.height = Math.max(16, Math.round(height));

    const archetype = template.sceneConfig.archetype;
    this.transparentBg = archetype === 'perspective_split_3d';

    try {
      const shared = options?.sharedHost;
      const THREE = shared ? shared.THREE : await import('three');
      this.THREE = THREE;
      this.lookAtVec = new THREE.Vector3(0, 0.15, 0);

      let renderer: ThreeNamespace.WebGLRenderer;
      let offscreen: HTMLCanvasElement;

      if (shared) {
        renderer = shared.renderer;
        offscreen = shared.canvas;
        this.ownsRenderer = false;
      } else {
        offscreen = document.createElement('canvas');
        offscreen.width = this.width;
        offscreen.height = this.height;

        const testGl =
          offscreen.getContext('webgl2', {
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: true,
          }) ||
          offscreen.getContext('webgl', {
            alpha: true,
            antialias: true,
            preserveDrawingBuffer: true,
          });

        if (!testGl) {
          this.isSupported = false;
          return false;
        }

        let isSoftwareRenderer = false;
        try {
          const dbg = testGl.getExtension('WEBGL_debug_renderer_info');
          if (dbg) {
            const rendererStr = String(
              testGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || ''
            );
            isSoftwareRenderer =
              /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
          }
        } catch {
          // ignore probe failure
        }

        renderer = new THREE.WebGLRenderer({
          canvas: offscreen,
          context: testGl as WebGLRenderingContext,
          alpha: true,
          antialias: !isSoftwareRenderer,
          preserveDrawingBuffer: true,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(this.width, this.height, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        this.ownsRenderer = true;
      }

      if (this.transparentBg) {
        renderer.setClearColor(0x000000, 0);
      } else {
        renderer.setClearColor(0x000000, 1);
      }

      const scene = new THREE.Scene();
      const bg = template.sceneConfig.background;
      if (!this.transparentBg) {
        scene.background = new THREE.Color(bg.primaryColor);
        scene.fog = new THREE.FogExp2(bg.primaryColor, archetype === 'depth_corridor_3d' ? 0.065 : 0.04);
      } else {
        scene.background = null;
      }

      const camCfg = template.sceneConfig.camera3d;
      const fov = camCfg?.fov ?? (this.height > this.width ? 48 : 38);
      const camera = new THREE.PerspectiveCamera(
        fov,
        this.width / Math.max(1, this.height),
        0.1,
        120
      );

      // Studio PBR Environment via PMREMGenerator + RoomEnvironment (shared when using sharedHost)
      if (shared) {
        scene.environment = shared.envTexture;
        this.ownsEnv = false;
      } else {
        const { RoomEnvironment } = await import(
          'three/examples/jsm/environments/RoomEnvironment.js'
        );
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        roomEnv.dispose();
        pmrem.dispose();
        this.envRenderTarget = envRT;
        this.ownsEnv = true;
      }

      const hemi = new THREE.HemisphereLight('#DCEBFF', '#181410', 0.95);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight('#FFF3DC', 1.85);
      keyLight.position.set(4, 6, 5);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(bg.accentColor, 1.2);
      rimLight.position.set(-5, 3, -4);
      scene.add(rimLight);

      // Prepare cropped CanvasTextures for all user photos
      const [texW, texH] = options?.textureSize ?? [768, 1000];
      const photoCount = Math.max(1, assets.photos.length);
      for (let i = 0; i < photoCount; i += 1) {
        const photo = assets.photos[i];
        const tex = new THREE.CanvasTexture(
          this.createCroppedCanvas(photo.bitmap, texW, texH)
        );
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        this.photoTextures.push(tex);
      }

      const bezelMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(
          template.sceneConfig.motion.frameStyle === 'gold_bezel'
            ? bg.accentColor
            : '#D8DDE6'
        ),
        metalness: 0.88,
        roughness: 0.2,
      });
      this.materials.push(bezelMat);

      const cardW = 1.65;
      const cardH = 2.15;

      // Archetype-specific studio stage & props
      if (!this.transparentBg && archetype !== 'z_stack_fly_3d' && archetype !== 'card_flip_3d') {
        const floorGeo = new THREE.CircleGeometry(12, 64);
        const floorMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.secondaryColor),
          roughness: archetype === 'mirror_floor_3d' ? 0.14 : 0.38,
          metalness: archetype === 'mirror_floor_3d' ? 0.72 : 0.42,
          transparent: true,
          opacity: archetype === 'mirror_floor_3d' ? 0.88 : 0.72,
        });
        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.y = archetype === 'mirror_floor_3d' ? -1.12 : -1.7;
        scene.add(floorMesh);
        this.floorMesh = floorMesh;
        this.geometries.push(floorGeo);
        this.materials.push(floorMat);
      }

      // Build archetype-specific 3D stage props & geometries
      if (archetype === 'helix_spiral_3d') {
        const colGeo = new THREE.CylinderGeometry(0.12, 0.12, 7.5, 24);
        const colMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.accentColor),
          emissive: new THREE.Color(bg.accentColor),
          emissiveIntensity: 0.65,
          metalness: 0.8,
          roughness: 0.2,
        });
        const colMesh = new THREE.Mesh(colGeo, colMat);
        scene.add(colMesh);
        this.geometries.push(colGeo);
        this.materials.push(colMat);
      } else if (archetype === 'depth_corridor_3d') {
        const stripGeo = new THREE.PlaneGeometry(0.14, 24);
        const stripMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.accentColor),
          emissive: new THREE.Color(bg.accentColor),
          emissiveIntensity: 0.85,
          roughness: 0.2,
        });
        const sL = new THREE.Mesh(stripGeo, stripMat);
        sL.rotation.x = -Math.PI / 2;
        sL.position.set(-1.1, -1.67, -6);
        const sR = new THREE.Mesh(stripGeo, stripMat);
        sR.rotation.x = -Math.PI / 2;
        sR.position.set(1.1, -1.67, -6);
        scene.add(sL, sR);
        this.geometries.push(stripGeo);
        this.materials.push(stripMat);
      } else if (archetype === 'pedestal_stage_3d') {
        const pedGroup = new THREE.Group();
        const baseGeo = new THREE.CylinderGeometry(1.4, 1.58, 0.35, 48);
        const colGeo = new THREE.CylinderGeometry(0.95, 1.05, 0.65, 48);
        const rimGeo = new THREE.TorusGeometry(1.06, 0.04, 16, 64);
        const pedMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.secondaryColor),
          metalness: 0.45,
          roughness: 0.35,
        });
        const baseM = new THREE.Mesh(baseGeo, pedMat);
        baseM.position.y = -1.48;
        const colM = new THREE.Mesh(colGeo, pedMat);
        colM.position.y = -1.05;
        const rimM = new THREE.Mesh(rimGeo, bezelMat);
        rimM.rotation.x = Math.PI / 2;
        rimM.position.y = -0.73;
        pedGroup.add(baseM, colM, rimM);
        scene.add(pedGroup);
        this.propGroup = pedGroup;

        const coneGeo = new THREE.ConeGeometry(2.2, 5.2, 40, 1, true);
        const coneMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(bg.accentColor),
          transparent: true,
          opacity: 0.12,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.y = 1.65;
        scene.add(cone);
        this.spotlightCone = cone;
        this.geometries.push(baseGeo, colGeo, rimGeo, coneGeo);
        this.materials.push(pedMat, coneMat);
      } else if (archetype === 'constellation_3d') {
        const rGeo = new THREE.TorusGeometry(3.2, 0.025, 16, 120);
        const rMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.accentColor),
          emissive: new THREE.Color(bg.accentColor),
          emissiveIntensity: 0.45,
          metalness: 0.9,
          roughness: 0.2,
        });
        const r1 = new THREE.Mesh(rGeo, rMat);
        r1.rotation.set(Math.PI / 2 + 0.52, 0.25, 0);
        const r2 = new THREE.Mesh(rGeo, rMat);
        r2.rotation.set(Math.PI / 2 - 0.52, -0.25, 0);
        scene.add(r1, r2);
        this.ringMesh = r1;
        this.ringMesh2 = r2;
        this.geometries.push(rGeo);
        this.materials.push(rMat);
      } else if (archetype === 'tilted_arc_3d' || archetype === 'cylinder_drum_3d' || archetype === 'photo_orbit_3d' || archetype === 'hero_3d_detail' || archetype === 'kinetic_to_orbit') {
        const ringGeo = new THREE.TorusGeometry(camCfg?.radius ?? 4.1, 0.025, 16, 120);
        const ringMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.accentColor),
          metalness: 0.9,
          roughness: 0.22,
          emissive: new THREE.Color(bg.accentColor),
          emissiveIntensity: 0.28,
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        if (archetype === 'tilted_arc_3d') {
          ringMesh.rotation.y = 0.42;
        }
        ringMesh.position.y = archetype === 'cylinder_drum_3d' ? -1.15 : -1.35;
        scene.add(ringMesh);
        this.ringMesh = ringMesh;
        this.geometries.push(ringGeo);
        this.materials.push(ringMat);
      } else if (archetype === 'page_turn_3d') {
        // Hardcover book base + central metallic spine
        const coverGeo = new THREE.BoxGeometry(3.45, 2.35, 0.08);
        const spineGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.35, 16);
        const coverMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bg.secondaryColor),
          roughness: 0.45,
          metalness: 0.25,
        });
        const bookBase = new THREE.Mesh(coverGeo, coverMat);
        bookBase.position.set(0, 0.15, -0.06);
        bookBase.rotation.x = -0.35;
        const spine = new THREE.Mesh(spineGeo, bezelMat);
        spine.position.set(0, 0.15, 0);
        spine.rotation.x = -0.35;
        scene.add(bookBase, spine);
        this.geometries.push(coverGeo, spineGeo);
        this.materials.push(coverMat);
      }

      // Build CardNodes per archetype
      const bezelGeo = new THREE.BoxGeometry(cardW + 0.12, cardH + 0.12, 0.06);
      const photoGeo = new THREE.PlaneGeometry(cardW, cardH);
      this.geometries.push(bezelGeo, photoGeo);

      if (archetype === 'cylinder_drum_3d') {
        const drumR = 2.65;
        const thetaSlice = (Math.PI * 2) / photoCount;
        const arcLen = thetaSlice * 0.88;
        const cylGeo = new THREE.CylinderGeometry(
          drumR,
          drumR,
          cardH,
          20,
          1,
          true,
          -arcLen * 0.5,
          arcLen
        );
        this.geometries.push(cylGeo);

        for (let i = 0; i < photoCount; i += 1) {
          const mat = new THREE.MeshStandardMaterial({
            map: this.photoTextures[i],
            roughness: 0.32,
            metalness: 0.08,
            side: THREE.DoubleSide,
          });
          this.materials.push(mat);
          const pivot = new THREE.Group();
          const mesh = new THREE.Mesh(cylGeo, mat);
          pivot.add(mesh);
          scene.add(pivot);
          this.cardNodes.push({
            pivot,
            frameMesh: mesh,
            photoMesh: mesh,
            baseAngle: i * thetaSlice,
            index: i,
          });
        }
      } else if (archetype === 'page_turn_3d') {
        const pageW = 1.56;
        const pageH = 2.15;
        for (let i = 0; i < photoCount; i += 1) {
          const pageGeo = new THREE.PlaneGeometry(pageW, pageH, 18, 2);
          // Shift geometry vertices so X runs 0..pageW (hinged at spine x=0!)
          pageGeo.translate(pageW * 0.5, 0, 0);
          const basePos = new Float32Array(pageGeo.attributes.position.array);
          this.geometries.push(pageGeo);

          const frontMat = new THREE.MeshStandardMaterial({
            map: this.photoTextures[i],
            roughness: 0.45,
            metalness: 0.04,
            side: THREE.DoubleSide,
          });
          this.materials.push(frontMat);

          const pivot = new THREE.Group();
          const pageMesh = new THREE.Mesh(pageGeo, frontMat);
          pivot.add(pageMesh);
          scene.add(pivot);

          this.cardNodes.push({
            pivot,
            frameMesh: pageMesh,
            photoMesh: pageMesh,
            pageGeo,
            basePagePos: basePos,
            baseAngle: 0,
            index: i,
          });
        }
      } else if (archetype === 'prism_cluster_3d') {
        const qW = cardW * 0.5;
        const qH = cardH * 0.5;
        const offsets = [
          { ox: -qW * 0.5, oy: qH * 0.5, u0: 0, u1: 0.5, v0: 0.5, v1: 1 },
          { ox: qW * 0.5, oy: qH * 0.5, u0: 0.5, u1: 1, v0: 0.5, v1: 1 },
          { ox: -qW * 0.5, oy: -qH * 0.5, u0: 0, u1: 0.5, v0: 0, v1: 0.5 },
          { ox: qW * 0.5, oy: -qH * 0.5, u0: 0.5, u1: 1, v0: 0, v1: 0.5 },
        ];
        const pivot = new THREE.Group();
        const quads: Array<{ mesh: ThreeNamespace.Mesh; ox: number; oy: number }> = [];
        const mainMat = new THREE.MeshStandardMaterial({
          map: this.photoTextures[0],
          roughness: 0.28,
          metalness: 0.1,
          side: THREE.DoubleSide,
        });
        this.materials.push(mainMat);

        offsets.forEach((o) => {
          const qGeo = new THREE.PlaneGeometry(qW - 0.02, qH - 0.02);
          const uv = qGeo.attributes.uv;
          uv.setXY(0, o.u0, o.v1);
          uv.setXY(1, o.u1, o.v1);
          uv.setXY(2, o.u0, o.v0);
          uv.setXY(3, o.u1, o.v0);
          uv.needsUpdate = true;
          this.geometries.push(qGeo);
          const qMesh = new THREE.Mesh(qGeo, mainMat);
          pivot.add(qMesh);
          quads.push({ mesh: qMesh, ox: o.ox, oy: o.oy });
        });
        scene.add(pivot);
        this.cardNodes.push({
          pivot,
          frameMesh: quads[0].mesh,
          photoMesh: quads[0].mesh,
          quads,
          baseAngle: 0,
          index: 0,
        });
      } else {
        const nodeCount = archetype === 'card_flip_3d' ? Math.min(6, Math.max(4, photoCount)) : photoCount;
        for (let i = 0; i < nodeCount; i += 1) {
          const texFront = this.photoTextures[i % photoCount];
          const texBack =
            archetype === 'card_flip_3d'
              ? this.photoTextures[(i + nodeCount) % photoCount]
              : texFront;

          const frontMat = new THREE.MeshStandardMaterial({
            map: texFront,
            roughness: 0.35,
            metalness: 0.06,
          });
          const backMat =
            texBack === texFront
              ? frontMat
              : new THREE.MeshStandardMaterial({
                  map: texBack,
                  roughness: 0.35,
                  metalness: 0.06,
                });
          this.materials.push(frontMat);
          if (backMat !== frontMat) this.materials.push(backMat);

          const pivot = new THREE.Group();
          const frameMesh = new THREE.Mesh(bezelGeo, bezelMat);
          const photoMesh = new THREE.Mesh(photoGeo, frontMat);
          photoMesh.position.z = 0.033;

          const backMesh = new THREE.Mesh(photoGeo, backMat);
          backMesh.rotation.y = Math.PI;
          backMesh.position.z = -0.033;

          pivot.add(frameMesh, photoMesh, backMesh);

          let reflectionMesh: ThreeNamespace.Mesh | undefined;
          if (archetype === 'mirror_floor_3d') {
            const reflMat = new THREE.MeshBasicMaterial({
              map: texFront,
              transparent: true,
              opacity: 0.28,
            });
            this.materials.push(reflMat);
            reflectionMesh = new THREE.Mesh(photoGeo, reflMat);
            reflectionMesh.scale.y = -1;
            reflectionMesh.position.set(0, -cardH - 0.16, 0.033);
            pivot.add(reflectionMesh);
          }

          scene.add(pivot);

          this.cardNodes.push({
            pivot,
            frameMesh,
            photoMesh,
            backMesh,
            reflectionMesh,
            baseAngle: (i / nodeCount) * Math.PI * 2,
            index: i,
          });
        }
      }

      this.canvas = offscreen;
      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.isSupported = true;
      return true;
    } catch {
      this.isSupported = false;
      this.dispose();
      return false;
    }
  }

  private createCroppedCanvas(
    bitmap: MotionDecodedBitmap,
    w: number,
    h: number
  ): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx) {
      const bw = ('naturalWidth' in bitmap && bitmap.naturalWidth > 0 ? bitmap.naturalWidth : bitmap.width) || 1;
      const bh = ('naturalHeight' in bitmap && bitmap.naturalHeight > 0 ? bitmap.naturalHeight : bitmap.height) || 1;
      const targetRatio = w / h;
      const srcRatio = bw / bh;
      let sw = bw;
      let sh = bh;
      if (srcRatio > targetRatio) sw = bh * targetRatio;
      else sh = bw / targetRatio;
      const sx = (bw - sw) * 0.5;
      const sy = (bh - sh) * 0.5;
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
    }
    return c;
  }

  renderFrame(timeSec: number): void {
    if (
      !this.renderer ||
      !this.scene ||
      !this.camera ||
      !this.template ||
      !this.lookAtVec
    ) {
      return;
    }

    const duration = Math.max(4, this.template.durationSec);
    const t = Math.max(0, Math.min(duration, timeSec));
    const norm = clamp01(t / duration);
    const camCfg = this.template.sceneConfig.camera3d;
    const radius = camCfg?.radius ?? 4.1;
    const archetype = this.template.sceneConfig.archetype;
    const n = Math.max(1, this.cardNodes.length);
    const ease = this.template.sceneConfig.motion.easing;
    const intro = applyEasing(ease, clamp01(t / 0.85));

    this.lookAtVec.set(0, 0.15, 0);

    if (archetype === 'cube_spin_3d') {
      // C02: Tight closed solid cube + stepped 90° snap pauses per face
      const r = 0.885;
      const faces = [
        { pos: [0, 0, r], rot: [0, 0, 0] },
        { pos: [r, 0, 0], rot: [0, Math.PI / 2, 0] },
        { pos: [0, 0, -r], rot: [0, Math.PI, 0] },
        { pos: [-r, 0, 0], rot: [0, -Math.PI / 2, 0] },
        { pos: [0, r, 0], rot: [-Math.PI / 2, 0, 0] },
        { pos: [0, -r, 0], rot: [Math.PI / 2, 0, 0] },
      ];
      // Stepped turn with pause on each face
      const stepFloat = norm * 5;
      const stepIdx = Math.floor(stepFloat);
      const stepFrac = stepFloat - stepIdx;
      const turnEase = applyEasing('easeOutBack', clamp01((stepFrac - 0.55) / 0.45));
      const spinY = (stepIdx + turnEase) * (Math.PI / 2);
      const spinX = Math.sin(norm * Math.PI * 2) * 0.28 + (norm > 0.82 ? 0.35 : 0);

      this.cardNodes.forEach((node, idx) => {
        const f = faces[idx % faces.length];
        const cosY = Math.cos(spinY);
        const sinY = Math.sin(spinY);
        const x = f.pos[0] * cosY - f.pos[2] * sinY;
        const z = f.pos[0] * sinY + f.pos[2] * cosY;
        node.pivot.position.set(x * intro, (f.pos[1] + 0.25) * intro, z * intro);
        node.pivot.rotation.set(f.rot[0] + spinX * 0.35, f.rot[1] - spinY, f.rot[2]);
        node.pivot.scale.setScalar(0.95 * intro);
      });
      this.camera.position.set(0, 0.55, 5.4);
    } else if (archetype === 'helix_spiral_3d') {
      // C03: Ascending camera tracking up a DNA helix column
      const totalH = 5.6;
      this.cardNodes.forEach((node, idx) => {
        const angle = idx * 1.15 + norm * Math.PI * 1.2;
        const yPos = ((idx / Math.max(1, n - 1)) - 0.5) * totalH;
        const r = radius * 0.62;
        node.pivot.position.set(Math.cos(angle) * r, yPos, Math.sin(angle) * r);
        node.pivot.rotation.set(0, -angle + Math.PI / 2, 0);
        node.pivot.scale.setScalar(0.84 * intro);
      });
      const climbY = lerp(-2.0, 2.2, norm);
      const pullBack = norm > 0.82 ? lerp(6.2, 8.6, (norm - 0.82) / 0.18) : 6.2;
      this.camera.position.set(Math.sin(norm * Math.PI * 2) * 0.9, climbY, pullBack);
      this.lookAtVec.set(0, climbY * 0.75, 0);
    } else if (archetype === 'depth_corridor_3d') {
      // C04: True first-person dolly flight down museum corridor with subtle left/right glance
      const corridorSpan = n * 2.5;
      const camZ = lerp(4.4, -corridorSpan + 4.8, norm);
      const glanceX = Math.sin(norm * Math.PI * n) * 0.45;
      this.cardNodes.forEach((node, idx) => {
        const side = idx % 2 === 0 ? -2.05 : 2.05;
        const z = -idx * 2.5;
        node.pivot.position.set(side, 0.15, z);
        node.pivot.rotation.set(0, side < 0 ? 0.36 : -0.36, 0);
        node.pivot.scale.setScalar(intro);
      });
      this.camera.position.set(0, 0.25, camZ);
      this.lookAtVec.set(glanceX, 0.15, camZ - 4.2);
    } else if (archetype === 'card_flip_3d') {
      // C05: Flat 2x2 or 2x3 matrix performing staggered 180° domino flips
      const cols = this.height > this.width ? 2 : 3;
      const rows = Math.ceil(n / cols);
      const gapX = 1.95;
      const gapY = 2.45;
      const flipCycle = (norm * 1.4) % 1;

      this.cardNodes.forEach((node, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = (col - (cols - 1) * 0.5) * gapX;
        const y = ((rows - 1) * 0.5 - row) * gapY + 0.25;
        const delay = (col + row) * 0.11;
        const localFlip = clamp01((flipCycle - 0.2 - delay) / 0.38);
        const rotY = applyEasing('easeOutBack', localFlip) * Math.PI;
        node.pivot.position.set(x, y, 0);
        node.pivot.rotation.set(0, rotY, 0);
        node.pivot.scale.setScalar(0.86 * intro);
      });
      this.camera.position.set(0, 0.25, this.height > this.width ? 8.8 : 7.0);
    } else if (archetype === 'floating_wall_3d') {
      // C06: Large salon gallery wall tilted 22° with smooth camera inspection across artworks
      const wallPositions = this.cardNodes.map((_, idx) => ({
        x: (idx - (n - 1) * 0.5) * 2.35,
        y: (idx % 2 === 0 ? 0.65 : -0.45) + 0.2,
        scale: idx % 3 === 0 ? 1.12 : 0.88,
      }));
      this.cardNodes.forEach((node, idx) => {
        const wp = wallPositions[idx];
        node.pivot.position.set(wp.x, wp.y, 0);
        node.pivot.rotation.set(0, -0.35, 0);
        node.pivot.scale.setScalar(wp.scale * intro);
      });
      const focusIdx = Math.min(n - 1, Math.floor(norm * n));
      const nextIdx = Math.min(n - 1, focusIdx + 1);
      const localP = applyEasing('easeInOutCubic', (norm * n) % 1);
      const targetX = lerp(wallPositions[focusIdx].x, wallPositions[nextIdx].x, localP);
      const targetY = lerp(wallPositions[focusIdx].y, wallPositions[nextIdx].y, localP);
      const pullOut = norm > 0.85 ? lerp(5.2, 9.5, (norm - 0.85) / 0.15) : 5.2;
      this.camera.position.set(targetX * 0.85, targetY, pullOut);
      this.lookAtVec.set(targetX, targetY, 0);
    } else if (archetype === 'cylinder_drum_3d') {
      // C07: Continuous curved cylindrical drum viewed from low angle
      const rot = norm * Math.PI * 2;
      this.cardNodes.forEach((node) => {
        node.pivot.position.set(0, 0.15, 0);
        node.pivot.rotation.set(0, node.baseAngle + rot, 0);
        node.pivot.scale.setScalar(intro);
      });
      this.camera.position.set(0, -0.45, this.height > this.width ? 7.6 : 6.4);
      this.lookAtVec.set(0, 0.35, 0);
    } else if (archetype === 'z_stack_fly_3d') {
      // C08: Concentric tunnel frames aligned on Z axis; camera blasts straight through each frame!
      const spacingZ = 4.2;
      const camZ = lerp(3.4, -(n - 1) * spacingZ + 3.2, norm);
      this.cardNodes.forEach((node, idx) => {
        node.pivot.position.set(0, 0.2, -idx * spacingZ);
        node.pivot.rotation.set(0, 0, Math.sin(idx * 0.7) * 0.04);
        node.pivot.scale.setScalar(1.05 * intro);
      });
      this.camera.position.set(0, 0.2, camZ);
      this.lookAtVec.set(0, 0.2, camZ - 5);
    } else if (archetype === 'page_turn_3d') {
      // C09: Open hardcover 3D catalog with real cylindrical page-curl vertex deformation across spine
      const turnRate = norm * n;
      this.cardNodes.forEach((node, idx) => {
        node.pivot.position.set(0, 0.15, 0.04 + (n - idx) * 0.008);
        node.pivot.rotation.set(-0.35, 0, 0);
        node.pivot.scale.setScalar(intro);

        const localTurn = clamp01(turnRate - idx);
        const flipAngle = applyEasing('easeInOutCubic', localTurn) * Math.PI;
        if (node.pageGeo && node.basePagePos) {
          const pos = node.pageGeo.attributes.position;
          const base = node.basePagePos;
          const curlAmp = Math.sin(localTurn * Math.PI) * 0.45;
          for (let v = 0; v < pos.count; v += 1) {
            const bx = base[v * 3];
            const by = base[v * 3 + 1];
            const xNorm = clamp01(bx / 1.56);
            const angle = flipAngle - curlAmp * xNorm * 0.65;
            const nx = Math.cos(angle) * bx;
            const nz = Math.sin(angle) * bx + Math.sin(xNorm * Math.PI) * curlAmp * 0.4;
            pos.setXYZ(v, nx, by, nz);
          }
          pos.needsUpdate = true;
          node.pageGeo.computeVertexNormals();
        }
      });
      this.camera.position.set(0, 1.0, this.height > this.width ? 5.6 : 4.2);
      this.lookAtVec.set(0, 0.15, 0);
    } else if (archetype === 'tilted_arc_3d') {
      // C10: Semicircular open planetary arc tilted 24° diagonally
      const tiltRad = 0.42; // ~24 deg
      const r = radius * 0.95;
      this.cardNodes.forEach((node, idx) => {
        const span = Math.PI * 1.15;
        const offset = ((idx / n + norm) % 1) * span - span * 0.5;
        const x = Math.sin(offset) * r;
        const z = Math.cos(offset) * r - r * 0.25;
        const y = x * Math.sin(tiltRad) + 0.2;
        node.pivot.position.set(x * Math.cos(tiltRad), y, z);
        node.pivot.rotation.set(0, offset * 0.7, tiltRad * 0.35);
        const centerBoost = clamp01(1 - Math.abs(offset) / (span * 0.5));
        node.pivot.scale.setScalar((0.72 + centerBoost * 0.42) * intro);
      });
      this.camera.position.set(0, 0.6, this.height > this.width ? 8.2 : 7.0);
    } else if (archetype === 'ribbon_twist_3d') {
      // C11: Smooth S-curve sine ribbon where cards glide & twist along the curve tangent
      this.cardNodes.forEach((node, idx) => {
        const phase = ((idx / n + norm) % 1) * Math.PI * 2;
        const x = Math.sin(phase) * 2.8;
        const z = Math.cos(phase * 2) * 1.4;
        const y = Math.cos(phase) * 0.75 + 0.2;
        node.pivot.position.set(x, y, z);
        node.pivot.rotation.set(Math.sin(phase) * 0.18, Math.cos(phase) * 0.45, Math.sin(phase * 2) * 0.15);
        const frontness = clamp01((z + 1.4) / 2.8);
        node.pivot.scale.setScalar((0.68 + frontness * 0.38) * intro);
      });
      this.camera.position.set(0, 0.35, this.height > this.width ? 7.8 : 6.6);
    } else if (archetype === 'pedestal_stage_3d') {
      // C12: Only 1 hero photo stands on the central metallic pedestal under spotlight, rotating & swapping!
      const slideFloat = norm * n;
      const activeIdx = Math.min(n - 1, Math.floor(slideFloat));
      const localP = slideFloat - activeIdx;
      const swapSpin = localP > 0.78 ? applyEasing('easeInOutCubic', (localP - 0.78) / 0.22) * Math.PI : 0;

      this.cardNodes.forEach((node, idx) => {
        const isCurrent = idx === activeIdx;
        node.pivot.visible = isCurrent;
        if (isCurrent) {
          node.pivot.position.set(0, 0.45, 0);
          node.pivot.rotation.set(0, Math.sin(localP * Math.PI) * 0.35 + swapSpin, 0);
          node.pivot.scale.setScalar(1.05 * intro);
        }
      });
      if (this.spotlightCone) {
        const mat = this.spotlightCone.material as ThreeNamespace.MeshBasicMaterial;
        mat.opacity = localP > 0.78 ? 0.05 : 0.14;
      }
      this.camera.position.set(0, 0.55, this.height > this.width ? 6.2 : 5.2);
    } else if (archetype === 'mirror_floor_3d') {
      // C13: Wide showroom row with true 1:1 floor reflections & low-angle horizontal dolly tracking
      const spacing = 2.45;
      const totalSpan = (n - 1) * spacing;
      this.cardNodes.forEach((node, idx) => {
        const x = idx * spacing;
        node.pivot.position.set(x, 0.05, 0);
        node.pivot.rotation.set(0, 0, 0);
        node.pivot.scale.setScalar(intro);
      });
      const dollyX = lerp(0, totalSpan, norm);
      this.camera.position.set(dollyX, -0.35, this.height > this.width ? 5.8 : 4.8);
      this.lookAtVec.set(dollyX, 0.1, 0);
    } else if (archetype === 'prism_cluster_3d') {
      // C14: 4 quadrant tiles exploding in 3D depth, switching photo texture mid-air, and converging cleanly
      const beatFloat = norm * this.photoTextures.length;
      const beatIdx = Math.min(this.photoTextures.length - 1, Math.floor(beatFloat));
      const beatP = beatFloat - beatIdx;
      // Explode at start & end of beat, hold converged in middle 0.28..0.75
      let explode = 0;
      if (beatP < 0.28) explode = 1 - applyEasing('easeOutBack', beatP / 0.28);
      else if (beatP > 0.75) explode = applyEasing('easeInOutCubic', (beatP - 0.75) / 0.25);

      const node = this.cardNodes[0];
      if (node && node.quads) {
        const mat = node.quads[0].mesh.material as ThreeNamespace.MeshStandardMaterial;
        const targetTex = this.photoTextures[beatIdx];
        if (mat.map !== targetTex) {
          mat.map = targetTex;
          mat.needsUpdate = true;
        }
        node.quads.forEach((q, qi) => {
          const sx = q.ox < 0 ? -1 : 1;
          const sy = q.oy < 0 ? -1 : 1;
          q.mesh.position.set(
            q.ox + sx * explode * 1.15,
            q.oy + sy * explode * 0.95 + 0.2,
            explode * ((qi % 2 === 0 ? 1 : -1) * 1.4)
          );
          q.mesh.rotation.set(explode * sy * 0.7, explode * sx * 0.9, explode * sx * 0.3);
        });
        node.pivot.scale.setScalar(1.12 * intro);
      }
      this.camera.position.set(0, 0.25, this.height > this.width ? 6.2 : 5.0);
    } else if (archetype === 'constellation_3d') {
      // C15: Large Core card at center + tiny Satellite cards orbiting 2 intersecting tilted rings!
      const coreIdx = Math.min(n - 1, Math.floor(norm * n));
      this.cardNodes.forEach((node, idx) => {
        if (idx === coreIdx) {
          node.pivot.position.set(0, 0.25, 0);
          node.pivot.rotation.set(0, Math.sin(t * 0.9) * 0.22, 0);
          node.pivot.scale.setScalar(1.06 * intro);
        } else {
          const ringTilt = idx % 2 === 0 ? 0.52 : -0.52;
          const angle = node.baseAngle + norm * Math.PI * 2.4;
          const r = 3.15;
          const x = Math.cos(angle) * r;
          const z = Math.sin(angle) * r;
          const y = Math.sin(angle) * r * Math.sin(ringTilt) + 0.25;
          node.pivot.position.set(x, y, z * Math.cos(ringTilt));
          node.pivot.rotation.set(0, -angle, ringTilt * 0.2);
          node.pivot.scale.setScalar(0.42 * intro);
        }
      });
      this.camera.position.set(0, 0.65, this.height > this.width ? 8.8 : 7.4);
    } else if (archetype === 'perspective_split_3d') {
      // D14: Tilted 3D stack strictly positioned in the photo split half (right on landscape, top on portrait)
      const isPortrait = this.height > this.width;
      const slideFloat = norm * n;
      const activeIdx = Math.min(n - 1, Math.floor(slideFloat));
      const localP = slideFloat - activeIdx;
      const peelP = localP > 0.65 ? applyEasing('easeOutExpo', (localP - 0.65) / 0.35) : 0;

      this.cardNodes.forEach((node, idx) => {
        const rel = ((idx - activeIdx) % n + n) % n;
        const depthOffset = rel * -0.55;
        const baseX = isPortrait ? 0 : 1.35;
        const baseY = isPortrait ? 0.85 : 0.15;
        if (rel === 0 && peelP > 0.01) {
          node.pivot.position.set(baseX + peelP * 2.4, baseY - peelP * 0.4, 0.4 - peelP * 2.0);
          node.pivot.rotation.set(0.14, -0.38 - peelP * 0.6, 0);
          node.pivot.scale.setScalar(lerp(0.92, 0.55, peelP) * intro);
        } else {
          node.pivot.position.set(baseX + rel * 0.22, baseY - rel * 0.08, depthOffset);
          node.pivot.rotation.set(0.14, -0.38, 0);
          node.pivot.scale.setScalar(Math.max(0.45, 0.92 - rel * 0.12) * intro);
        }
      });
      this.camera.position.set(0, 0.15, isPortrait ? 6.8 : 5.6);
      this.lookAtVec.set(0, 0.15, 0);
    } else {
      // C01 Photo Orbit & Hybrid Orbit phases (D04 Act 1, D07 Act 2)
      const orbitRotation =
        norm * Math.PI * 2 * (camCfg?.orbitSpeed ? camCfg.orbitSpeed * 2.2 : 1.0);
      const effRadius = radius * (this.height > this.width ? 0.88 : 1.0);
      this.cardNodes.forEach((node, idx) => {
        const angle = node.baseAngle + orbitRotation;
        const x = Math.sin(angle) * effRadius;
        const z = Math.cos(angle) * effRadius;
        const bobY = Math.sin(t * 1.4 + idx * 0.8) * 0.1;
        node.pivot.position.set(x * intro, 0.28 + bobY, z * intro);
        node.pivot.rotation.set(
          Math.sin(angle) * 0.04,
          angle,
          Math.cos(angle) * -0.025
        );
        const frontness = clamp01((z / Math.max(0.5, effRadius) + 1) * 0.5);
        const s = (0.78 + frontness * 0.28) * intro;
        node.pivot.scale.setScalar(s);
      });

      const camDist = this.height > this.width ? 8.6 : 7.6;
      const camY = (camCfg?.elevation ?? 0.65) + Math.sin(norm * Math.PI * 2) * 0.22;
      this.camera.position.set(
        Math.sin(norm * Math.PI * 2) * 0.35,
        camY,
        camDist - Math.sin(norm * Math.PI) * 0.45
      );
    }

    if (this.ringMesh) {
      this.ringMesh.rotation.z = t * 0.25;
      this.ringMesh.scale.setScalar(intro);
    }
    if (this.ringMesh2) {
      this.ringMesh2.rotation.z = -t * 0.25;
      this.ringMesh2.scale.setScalar(intro);
    }
    this.camera.lookAt(this.lookAtVec);
    this.renderer.setClearColor(0x000000, this.transparentBg ? 0 : 1);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.cardNodes.length = 0;

    for (const tex of this.photoTextures) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
    }
    this.photoTextures.length = 0;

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

    if (this.ownsEnv && this.envRenderTarget) {
      try {
        this.envRenderTarget.dispose();
      } catch {
        // ignore
      }
    }
    this.envRenderTarget = null;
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
    this.canvas = null;
    this.ringMesh = null;
    this.ringMesh2 = null;
    this.floorMesh = null;
    this.propGroup = null;
    this.spotlightCone = null;
  }
}
