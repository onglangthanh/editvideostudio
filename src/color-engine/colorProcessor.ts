import { ColorAdjustments, LutReference } from '../types/studio';
import { CubeLutAsset, DEFAULT_COLOR_ADJUSTMENTS } from '../types/template';

export interface ActiveLutPayload {
  id: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  data: Float32Array;
}

export function hexToRgbNormalized(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return fallback;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

export function hasActiveColorTransform(
  adj?: ColorAdjustments,
  lut?: LutReference
): boolean {
  if (lut && lut.enabled && lut.lutId && lut.intensity > 0.005) return true;
  if (!adj) return false;
  if (adj.duotone?.enabled && (adj.duotone.intensity ?? 0) > 0.005) return true;
  return (
    Math.abs(adj.exposure) > 0.005 ||
    Math.abs(adj.contrast) > 0.005 ||
    Math.abs(adj.saturation) > 0.005 ||
    Math.abs(adj.temperature) > 0.005 ||
    Math.abs(adj.tint) > 0.005 ||
    Math.abs(adj.highlights) > 0.005 ||
    Math.abs(adj.shadows) > 0.005 ||
    Math.abs(adj.gamma - 1) > 0.005
  );
}

/**
 * Combines template-level global color and clip-level color adjustments deterministically.
 */
export function combineColorAdjustments(
  globalAdj?: ColorAdjustments,
  clipAdj?: ColorAdjustments
): ColorAdjustments {
  const g = globalAdj ?? DEFAULT_COLOR_ADJUSTMENTS;
  const c = clipAdj ?? DEFAULT_COLOR_ADJUSTMENTS;
  const activeDuotone =
    c.duotone?.enabled && (c.duotone.intensity ?? 0) > 0.005
      ? c.duotone
      : g.duotone?.enabled && (g.duotone.intensity ?? 0) > 0.005
      ? g.duotone
      : undefined;
  return {
    exposure: Math.max(-2, Math.min(2, g.exposure + c.exposure)),
    contrast: Math.max(-1, Math.min(1, g.contrast + c.contrast)),
    saturation: Math.max(-1, Math.min(1, g.saturation + c.saturation)),
    temperature: Math.max(-1, Math.min(1, g.temperature + c.temperature)),
    tint: Math.max(-1, Math.min(1, g.tint + c.tint)),
    highlights: Math.max(-1, Math.min(1, g.highlights + c.highlights)),
    shadows: Math.max(-1, Math.min(1, g.shadows + c.shadows)),
    gamma: Math.max(0.25, Math.min(3, g.gamma * c.gamma)),
    ...(activeDuotone ? { duotone: { ...activeDuotone } } : {}),
  };
}

export function cubeLutToPayload(asset: CubeLutAsset): ActiveLutPayload {
  return {
    id: asset.id,
    size: asset.size,
    domainMin: asset.domainMin,
    domainMax: asset.domainMax,
    data: asset.data,
  };
}

const VERT_SRC = `
attribute vec2 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform sampler2D u_lut;
uniform float u_hasLut;
uniform float u_lutSize;
uniform float u_lutIntensity;
uniform vec3 u_domainMin;
uniform vec3 u_domainMax;

uniform float u_exposure;
uniform float u_gamma;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_contrast;
uniform float u_temperature;
uniform float u_tint;
uniform float u_saturation;
uniform float u_duotoneEnabled;
uniform float u_duotoneIntensity;
uniform vec3 u_duotoneShadow;
uniform vec3 u_duotoneHighlight;

vec3 samplePacked3DLut(vec3 color) {
  float N = u_lutSize;
  vec3 span = max(vec3(0.0001), u_domainMax - u_domainMin);
  vec3 c = clamp((color - u_domainMin) / span, 0.0, 1.0);
  float maxIdx = N - 1.0;
  float slice = c.b * maxIdx;
  float slice0 = floor(slice);
  float slice1 = min(maxIdx, slice0 + 1.0);
  float f = slice - slice0;

  float totalW = N * N;
  float u0 = (slice0 * N + c.r * maxIdx + 0.5) / totalW;
  float u1 = (slice1 * N + c.r * maxIdx + 0.5) / totalW;
  float v = (c.g * maxIdx + 0.5) / N;

  vec3 col0 = texture2D(u_lut, vec2(u0, v)).rgb;
  vec3 col1 = texture2D(u_lut, vec2(u1, v)).rgb;
  return mix(col0, col1, f);
}

void main() {
  vec4 texel = texture2D(u_tex, v_uv);
  vec3 col = texel.rgb;

  // 1. Exposure
  col *= pow(2.0, u_exposure);
  col = clamp(col, 0.0, 1.0);

  // 2. Gamma
  float invGamma = 1.0 / max(0.2, u_gamma);
  col = pow(max(col, vec3(0.0)), vec3(invGamma));

  // 3. Highlights / Shadows
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float shadowMask = pow(1.0 - luma, 2.0);
  float highMask = pow(luma, 2.0);
  col += u_shadows * 0.35 * shadowMask;
  col += u_highlights * 0.35 * highMask;
  col = clamp(col, 0.0, 1.0);

  // 4. Contrast
  float cFactor = 1.0 + u_contrast * 0.85;
  col = clamp((col - 0.5) * cFactor + 0.5, 0.0, 1.0);

  // 5. Temperature & Tint
  col.r = clamp(col.r + u_temperature * 0.14 + u_tint * 0.05, 0.0, 1.0);
  col.g = clamp(col.g - u_tint * 0.08, 0.0, 1.0);
  col.b = clamp(col.b - u_temperature * 0.14 + u_tint * 0.05, 0.0, 1.0);

  // 6. Saturation
  float lumaSat = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(lumaSat), col, 1.0 + u_saturation), 0.0, 1.0);

  // 7. 3D Cube LUT
  if (u_hasLut > 0.5) {
    vec3 lutCol = samplePacked3DLut(col);
    col = mix(col, lutCol, clamp(u_lutIntensity, 0.0, 1.0));
  }

  // 8. Duotone
  if (u_duotoneEnabled > 0.5 && u_duotoneIntensity > 0.005) {
    float duoLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 duoCol = mix(u_duotoneShadow, u_duotoneHighlight, duoLuma);
    col = mix(col, duoCol, clamp(u_duotoneIntensity, 0.0, 1.0));
  }

  gl_FragColor = vec4(col, texel.a);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error('Cannot create WebGL shader');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s) || '';
    gl.deleteShader(s);
    throw new Error(`Shader compile error: ${log}`);
  }
  return s;
}

/**
 * Shared Hardware-Accelerated Color + 3D LUT Pipeline.
 * Works identically in main-thread PreviewCanvas AND inside WebCodecs Export Web Workers
 * via OffscreenCanvas + WebGL1 packed 2D LUT textures (with transparent CPU fallback).
 */
export class WebGLColorPipeline {
  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private sourceTex: WebGLTexture | null = null;
  private lutTex: WebGLTexture | null = null;
  private activeLutCacheKey = '';
  private lastLutDataRef: Float32Array | null = null;
  private cpuFallbackCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;

  private width = 0;
  private height = 0;

  private ensureContext(w: number, h: number): boolean {
    if (this.gl && this.program && this.width === w && this.height === h) {
      return true;
    }

    if (!this.canvas) {
      if (typeof OffscreenCanvas !== 'undefined') {
        this.canvas = new OffscreenCanvas(w, h);
      } else if (typeof document !== 'undefined') {
        const el = document.createElement('canvas');
        el.width = w;
        el.height = h;
        this.canvas = el;
      } else {
        return false;
      }
    } else {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    this.width = w;
    this.height = h;

    if (!this.gl) {
      const gl = this.canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
        antialias: false,
      }) as WebGLRenderingContext | null;
      if (!gl) return false;
      this.gl = gl;

      try {
        const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
        const prog = gl.createProgram();
        if (!prog) return false;
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          return false;
        }
        gl.useProgram(prog);
        this.program = prog;

        // Fullscreen quad
        const posBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
          gl.STATIC_DRAW
        );
        const aPos = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        const uvBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
          gl.STATIC_DRAW
        );
        const aUv = gl.getAttribLocation(prog, 'a_uv');
        gl.enableVertexAttribArray(aUv);
        gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

        this.sourceTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

        this.lutTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      } catch {
        this.gl = null;
        return false;
      }
    }

    this.gl.viewport(0, 0, w, h);
    return true;
  }

  private uploadLutTextureIfNeeded(lut?: ActiveLutPayload | null): void {
    const gl = this.gl;
    if (!gl || !this.lutTex || !lut) return;
    const key = `${lut.id}_${lut.size}`;
    if (this.activeLutCacheKey === key && this.lastLutDataRef === lut.data) return;

    const N = lut.size;
    const texW = N * N;
    const texH = N;
    const packed = new Uint8Array(texW * texH * 4);

    // Pack Cube LUT (b slowest, g middle, r fastest) into 2D strips [slice * N + r, g]
    for (let b = 0; b < N; b++) {
      for (let g = 0; g < N; g++) {
        for (let r = 0; r < N; r++) {
          const srcIdx = ((b * N + g) * N + r) * 3;
          const x = b * N + r;
          const y = g;
          const dstIdx = (y * texW + x) * 4;
          packed[dstIdx] = Math.round(Math.max(0, Math.min(1, lut.data[srcIdx])) * 255);
          packed[dstIdx + 1] = Math.round(Math.max(0, Math.min(1, lut.data[srcIdx + 1])) * 255);
          packed[dstIdx + 2] = Math.round(Math.max(0, Math.min(1, lut.data[srcIdx + 2])) * 255);
          packed[dstIdx + 3] = 255;
        }
      }
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      texW,
      texH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      packed
    );
    this.activeLutCacheKey = key;
    this.lastLutDataRef = lut.data;
  }

  /**
   * Processes `sourceCanvas` through Exposure -> Gamma -> Highlights/Shadows -> Contrast
   * -> Temp/Tint -> Saturation -> 3D Cube LUT and returns the processed canvas.
   */
  processCanvas(
    sourceCanvas: OffscreenCanvas | HTMLCanvasElement,
    width: number,
    height: number,
    adjustments?: ColorAdjustments,
    lut?: ActiveLutPayload | null,
    lutIntensity = 1
  ): OffscreenCanvas | HTMLCanvasElement {
    const adj = adjustments ?? DEFAULT_COLOR_ADJUSTMENTS;
    const useLut = Boolean(lut && lutIntensity > 0.005);

    if (
      !useLut &&
      !hasActiveColorTransform(adj, undefined)
    ) {
      return sourceCanvas;
    }

    if (!this.ensureContext(width, height) || !this.gl || !this.program || !this.canvas) {
      return this.processCpuFallback(sourceCanvas, width, height, adj, lut ?? null, lutIntensity);
    }

    const gl = this.gl;
    const prog = this.program;
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      sourceCanvas as TexImageSource
    );
    gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 0);

    if (useLut && lut) {
      this.uploadLutTextureIfNeeded(lut);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_lut'), 1);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_hasLut'), 1);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_lutSize'), lut.size);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_lutIntensity'), lutIntensity);
      gl.uniform3fv(gl.getUniformLocation(prog, 'u_domainMin'), lut.domainMin);
      gl.uniform3fv(gl.getUniformLocation(prog, 'u_domainMax'), lut.domainMax);
    } else {
      gl.uniform1f(gl.getUniformLocation(prog, 'u_hasLut'), 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_lutSize'), 2);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_lutIntensity'), 0);
      gl.uniform3f(gl.getUniformLocation(prog, 'u_domainMin'), 0, 0, 0);
      gl.uniform3f(gl.getUniformLocation(prog, 'u_domainMax'), 1, 1, 1);
    }

    gl.uniform1f(gl.getUniformLocation(prog, 'u_exposure'), adj.exposure);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_gamma'), adj.gamma);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_highlights'), adj.highlights);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_shadows'), adj.shadows);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_contrast'), adj.contrast);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_temperature'), adj.temperature);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_tint'), adj.tint);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_saturation'), adj.saturation);

    const duo = adj.duotone;
    const duoEnabled = Boolean(duo?.enabled && (duo.intensity ?? 0) > 0.005);
    const duoShadow = hexToRgbNormalized(duo?.shadowColor, [0.06, 0.08, 0.14]);
    const duoHighlight = hexToRgbNormalized(duo?.highlightColor, [0.83, 0.64, 0.35]);
    gl.uniform1f(gl.getUniformLocation(prog, 'u_duotoneEnabled'), duoEnabled ? 1 : 0);
    gl.uniform1f(
      gl.getUniformLocation(prog, 'u_duotoneIntensity'),
      duoEnabled ? Math.max(0, Math.min(1, duo?.intensity ?? 0.8)) : 0
    );
    gl.uniform3f(gl.getUniformLocation(prog, 'u_duotoneShadow'), duoShadow[0], duoShadow[1], duoShadow[2]);
    gl.uniform3f(gl.getUniformLocation(prog, 'u_duotoneHighlight'), duoHighlight[0], duoHighlight[1], duoHighlight[2]);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }

  private processCpuFallback(
    sourceCanvas: OffscreenCanvas | HTMLCanvasElement,
    width: number,
    height: number,
    adj: ColorAdjustments,
    lut: ActiveLutPayload | null,
    lutIntensity: number
  ): OffscreenCanvas | HTMLCanvasElement {
    if (!this.cpuFallbackCanvas) {
      this.cpuFallbackCanvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(width, height)
          : document.createElement('canvas');
    }
    this.cpuFallbackCanvas.width = width;
    this.cpuFallbackCanvas.height = height;
    const ctx = this.cpuFallbackCanvas.getContext('2d') as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) return sourceCanvas;

    ctx.drawImage(sourceCanvas, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;

    const expMul = Math.pow(2, adj.exposure);
    const invGamma = 1 / Math.max(0.2, adj.gamma);
    const cFactor = 1 + adj.contrast * 0.85;
    const useLut = Boolean(lut && lutIntensity > 0.005);
    const duo = adj.duotone;
    const useDuotone = Boolean(duo?.enabled && (duo.intensity ?? 0) > 0.005);
    const duoInt = useDuotone ? Math.max(0, Math.min(1, duo?.intensity ?? 0.8)) : 0;
    const duoS = hexToRgbNormalized(duo?.shadowColor, [0.06, 0.08, 0.14]);
    const duoH = hexToRgbNormalized(duo?.highlightColor, [0.83, 0.64, 0.35]);

    for (let i = 0; i < d.length; i += 4) {
      let r = (d[i] / 255) * expMul;
      let g = (d[i + 1] / 255) * expMul;
      let b = (d[i + 2] / 255) * expMul;

      r = Math.pow(Math.max(0, Math.min(1, r)), invGamma);
      g = Math.pow(Math.max(0, Math.min(1, g)), invGamma);
      b = Math.pow(Math.max(0, Math.min(1, b)), invGamma);

      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const sh = adj.shadows * 0.35 * (1 - luma) * (1 - luma);
      const hi = adj.highlights * 0.35 * luma * luma;
      r = Math.max(0, Math.min(1, r + sh + hi));
      g = Math.max(0, Math.min(1, g + sh + hi));
      b = Math.max(0, Math.min(1, b + sh + hi));

      r = Math.max(0, Math.min(1, (r - 0.5) * cFactor + 0.5));
      g = Math.max(0, Math.min(1, (g - 0.5) * cFactor + 0.5));
      b = Math.max(0, Math.min(1, (b - 0.5) * cFactor + 0.5));

      r = Math.max(0, Math.min(1, r + adj.temperature * 0.14 + adj.tint * 0.05));
      g = Math.max(0, Math.min(1, g - adj.tint * 0.08));
      b = Math.max(0, Math.min(1, b - adj.temperature * 0.14 + adj.tint * 0.05));

      const lumaSat = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const sat = 1 + adj.saturation;
      r = Math.max(0, Math.min(1, lumaSat + (r - lumaSat) * sat));
      g = Math.max(0, Math.min(1, lumaSat + (g - lumaSat) * sat));
      b = Math.max(0, Math.min(1, lumaSat + (b - lumaSat) * sat));

      if (useLut && lut) {
        const sampled = sampleCubeLutCpu(lut, r, g, b);
        r = r + (sampled[0] - r) * lutIntensity;
        g = g + (sampled[1] - g) * lutIntensity;
        b = b + (sampled[2] - b) * lutIntensity;
      }

      if (useDuotone) {
        const dl = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const dr = duoS[0] + (duoH[0] - duoS[0]) * dl;
        const dg = duoS[1] + (duoH[1] - duoS[1]) * dl;
        const db = duoS[2] + (duoH[2] - duoS[2]) * dl;
        r = r + (dr - r) * duoInt;
        g = g + (dg - g) * duoInt;
        b = b + (db - b) * duoInt;
      }

      d[i] = Math.round(r * 255);
      d[i + 1] = Math.round(g * 255);
      d[i + 2] = Math.round(b * 255);
    }

    ctx.putImageData(imgData, 0, 0);
    return this.cpuFallbackCanvas;
  }

  dispose(): void {
    const gl = this.gl;
    if (gl) {
      if (this.sourceTex) gl.deleteTexture(this.sourceTex);
      if (this.lutTex) gl.deleteTexture(this.lutTex);
      if (this.program) gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.program = null;
    this.sourceTex = null;
    this.lutTex = null;
    this.canvas = null;
    this.cpuFallbackCanvas = null;
    this.activeLutCacheKey = '';
    this.lastLutDataRef = null;
  }
}

export function sampleCubeLutCpu(
  lut: ActiveLutPayload,
  r: number,
  g: number,
  b: number
): [number, number, number] {
  const N = lut.size;
  const maxIdx = N - 1;
  const spanR = Math.max(0.0001, lut.domainMax[0] - lut.domainMin[0]);
  const spanG = Math.max(0.0001, lut.domainMax[1] - lut.domainMin[1]);
  const spanB = Math.max(0.0001, lut.domainMax[2] - lut.domainMin[2]);

  const rf = Math.max(0, Math.min(1, (r - lut.domainMin[0]) / spanR)) * maxIdx;
  const gf = Math.max(0, Math.min(1, (g - lut.domainMin[1]) / spanG)) * maxIdx;
  const bf = Math.max(0, Math.min(1, (b - lut.domainMin[2]) / spanB)) * maxIdx;

  const r0 = Math.floor(rf);
  const g0 = Math.floor(gf);
  const b0 = Math.floor(bf);
  const r1 = Math.min(maxIdx, r0 + 1);
  const g1 = Math.min(maxIdx, g0 + 1);
  const b1 = Math.min(maxIdx, b0 + 1);

  const fr = rf - r0;
  const fg = gf - g0;
  const fb = bf - b0;

  const get = (ri: number, gi: number, bi: number, ch: number) =>
    lut.data[((bi * N + gi) * N + ri) * 3 + ch];

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c000 = get(r0, g0, b0, ch);
    const c100 = get(r1, g0, b0, ch);
    const c010 = get(r0, g1, b0, ch);
    const c110 = get(r1, g1, b0, ch);
    const c001 = get(r0, g0, b1, ch);
    const c101 = get(r1, g0, b1, ch);
    const c011 = get(r0, g1, b1, ch);
    const c111 = get(r1, g1, b1, ch);

    const c00 = c000 + (c100 - c000) * fr;
    const c10 = c010 + (c110 - c010) * fr;
    const c01 = c001 + (c101 - c001) * fr;
    const c11 = c011 + (c111 - c011) * fr;

    const c0 = c00 + (c10 - c00) * fg;
    const c1 = c01 + (c11 - c01) * fg;

    out[ch] = c0 + (c1 - c0) * fb;
  }
  return out;
}
