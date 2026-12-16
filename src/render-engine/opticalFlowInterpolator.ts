import { ALL_FORMATS, BlobSource, Input, VideoSample, VideoSampleSink } from 'mediabunny';
import { SlowMotionMode, SlowMotionQualityReport } from '../types/studio';
import { computeDynamicSlowMotionTargetFps, normalizeSourceFps } from '../utils/videoSpeedMath';
import { SlowMotionExportSummary } from './types';

export interface PairFlowDiagnostics {
  pairKey: string;
  isSceneCut: boolean;
  sceneCutScore: number; // 0..1
  occlusionRatio: number; // 0..1
  warpError: number; // 0..1
  avgMotionMagnitude: number; // 0..1
  qualityScore: number; // 0..1
  ghostingRisk: 'low' | 'medium' | 'high';
  distortionRisk: 'low' | 'medium' | 'high';
  warningReason?: string;
}

export class InterpolationQualityAccumulator {
  private interpolatedFrames = 0;
  private sceneCutsSkipped = 0;
  private pairDiagCount = 0;
  private qualitySum = 0;
  private highRiskPairs = 0;
  private fallbackTriggered = false;
  private warningReason: string | undefined;
  private readonly seenPairs = new Set<string>();

  recordDiag(diag: PairFlowDiagnostics): void {
    if (this.seenPairs.has(diag.pairKey)) return;
    this.seenPairs.add(diag.pairKey);
    if (this.seenPairs.size > 512) {
      this.seenPairs.clear();
      this.seenPairs.add(diag.pairKey);
    }

    if (diag.isSceneCut) {
      this.sceneCutsSkipped++;
    } else {
      this.pairDiagCount++;
      this.qualitySum += diag.qualityScore;
      if (diag.ghostingRisk === 'high' || diag.distortionRisk === 'high') {
        this.highRiskPairs++;
        if (!this.warningReason && diag.warningReason) {
          this.warningReason = diag.warningReason;
        }
      }
    }
  }

  recordInterpolatedFrame(): void {
    this.interpolatedFrames++;
  }

  markFallback(reason: string): void {
    this.fallbackTriggered = true;
    if (!this.warningReason) {
      this.warningReason = reason;
    }
  }

  toSummary(requestedFps?: number, negotiatedFps?: number): SlowMotionExportSummary | undefined {
    if (
      this.interpolatedFrames === 0 &&
      this.sceneCutsSkipped === 0 &&
      !this.fallbackTriggered
    ) {
      return undefined;
    }
    const avgQualityScore =
      this.pairDiagCount > 0 ? Number((this.qualitySum / this.pairDiagCount).toFixed(2)) : 1;

    let warningReason = this.warningReason;
    if (!warningReason && this.highRiskPairs > 0 && this.highRiskPairs >= Math.max(2, this.pairDiagCount * 0.25)) {
      warningReason =
        'Một số đoạn chuyển động quá nhanh đã tự động ưu tiên giữ nét khung gốc để hạn chế bóng mờ.';
    }

    return {
      interpolatedFrames: this.interpolatedFrames,
      sceneCutsSkipped: this.sceneCutsSkipped,
      avgQualityScore,
      fallbackTriggered: this.fallbackTriggered,
      warningReason,
      requestedFps,
      negotiatedFps,
    };
  }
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

const PRECISION_HEADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const LUMA_GRAD_FRAG = `
${PRECISION_HEADER}
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;

float calcLuma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec3 c0 = texture2D(u_tex, v_uv).rgb;
  vec3 c1 = texture2D(u_tex, v_uv + vec2(u_texel.x * 0.5, u_texel.y * 0.5)).rgb;
  vec3 c2 = texture2D(u_tex, v_uv - vec2(u_texel.x * 0.5, u_texel.y * 0.5)).rgb;
  float c = calcLuma((c0 + c1 + c2) * 0.3333);

  float l = calcLuma(texture2D(u_tex, v_uv - vec2(u_texel.x, 0.0)).rgb);
  float r = calcLuma(texture2D(u_tex, v_uv + vec2(u_texel.x, 0.0)).rgb);
  float d = calcLuma(texture2D(u_tex, v_uv - vec2(0.0, u_texel.y)).rgb);
  float u = calcLuma(texture2D(u_tex, v_uv + vec2(0.0, u_texel.y)).rgb);
  float gx = clamp((r - l) * 0.5 + 0.5, 0.0, 1.0);
  float gy = clamp((u - d) * 0.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(c, gx, gy, 1.0);
}
`;

const COARSE_PYR_FLOW_FRAG = `
${PRECISION_HEADER}
varying vec2 v_uv;
uniform sampler2D u_lumA;
uniform sampler2D u_lumB;
uniform vec2 u_baseSize;
uniform vec2 u_levelTexel;
uniform float u_maxFlowPx;

float patchError(vec2 uvA, vec2 uvB) {
  float err = 0.0;
  vec4 a0 = texture2D(u_lumA, uvA);
  vec4 b0 = texture2D(u_lumB, uvB);
  err += abs(a0.r - b0.r) * 0.65 + (abs(a0.g - b0.g) + abs(a0.b - b0.b)) * 0.35;

  vec4 ax1 = texture2D(u_lumA, uvA + vec2(u_levelTexel.x, 0.0));
  vec4 bx1 = texture2D(u_lumB, uvB + vec2(u_levelTexel.x, 0.0));
  err += abs(ax1.r - bx1.r) * 0.65 + (abs(ax1.g - bx1.g) + abs(ax1.b - bx1.b)) * 0.35;

  vec4 ax2 = texture2D(u_lumA, uvA - vec2(u_levelTexel.x, 0.0));
  vec4 bx2 = texture2D(u_lumB, uvB - vec2(u_levelTexel.x, 0.0));
  err += abs(ax2.r - bx2.r) * 0.65 + (abs(ax2.g - bx2.g) + abs(ax2.b - bx2.b)) * 0.35;

  vec4 ay1 = texture2D(u_lumA, uvA + vec2(0.0, u_levelTexel.y));
  vec4 by1 = texture2D(u_lumB, uvB + vec2(0.0, u_levelTexel.y));
  err += abs(ay1.r - by1.r) * 0.65 + (abs(ay1.g - by1.g) + abs(ay1.b - by1.b)) * 0.35;

  vec4 ay2 = texture2D(u_lumA, uvA - vec2(0.0, u_levelTexel.y));
  vec4 by2 = texture2D(u_lumB, uvB - vec2(0.0, u_levelTexel.y));
  err += abs(ay2.r - by2.r) * 0.65 + (abs(ay2.g - by2.g) + abs(ay2.b - by2.b)) * 0.35;

  return err * 0.2;
}

void main() {
  vec2 bestFlow = vec2(0.0);
  float bestErr = 999.0;
  float stepPx = u_maxFlowPx / 4.2;

  for (int iy = -4; iy <= 4; iy++) {
    for (int ix = -4; ix <= 4; ix++) {
      vec2 candPx = vec2(float(ix), float(iy)) * stepPx;
      vec2 uvB = clamp(v_uv + candPx / u_baseSize, vec2(0.002), vec2(0.998));
      float e = patchError(v_uv, uvB) + 0.00025 * (length(candPx) / max(1.0, u_maxFlowPx));
      if (e < bestErr) {
        bestErr = e;
        bestFlow = candPx;
      }
    }
  }

  vec2 encoded = clamp(bestFlow / (2.0 * u_maxFlowPx) + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(encoded, clamp(bestErr, 0.0, 1.0), 1.0);
}
`;

const REFINE_PYR_FLOW_FRAG = `
${PRECISION_HEADER}
varying vec2 v_uv;
uniform sampler2D u_lumA;
uniform sampler2D u_lumB;
uniform sampler2D u_prevFlow;
uniform vec2 u_baseSize;
uniform vec2 u_levelTexel;
uniform float u_maxFlowPx;
uniform float u_step1Px;
uniform float u_step2Px;

float patchError(vec2 uvA, vec2 uvB) {
  float err = 0.0;
  vec4 a0 = texture2D(u_lumA, uvA);
  vec4 b0 = texture2D(u_lumB, uvB);
  err += abs(a0.r - b0.r) * 0.65 + (abs(a0.g - b0.g) + abs(a0.b - b0.b)) * 0.35;

  vec4 ax1 = texture2D(u_lumA, uvA + vec2(u_levelTexel.x, 0.0));
  vec4 bx1 = texture2D(u_lumB, uvB + vec2(u_levelTexel.x, 0.0));
  err += abs(ax1.r - bx1.r) * 0.65 + (abs(ax1.g - bx1.g) + abs(ax1.b - bx1.b)) * 0.35;

  vec4 ax2 = texture2D(u_lumA, uvA - vec2(u_levelTexel.x, 0.0));
  vec4 bx2 = texture2D(u_lumB, uvB - vec2(u_levelTexel.x, 0.0));
  err += abs(ax2.r - bx2.r) * 0.65 + (abs(ax2.g - bx2.g) + abs(ax2.b - bx2.b)) * 0.35;

  vec4 ay1 = texture2D(u_lumA, uvA + vec2(0.0, u_levelTexel.y));
  vec4 by1 = texture2D(u_lumB, uvB + vec2(0.0, u_levelTexel.y));
  err += abs(ay1.r - by1.r) * 0.65 + (abs(ay1.g - by1.g) + abs(ay1.b - by1.b)) * 0.35;

  vec4 ay2 = texture2D(u_lumA, uvA - vec2(0.0, u_levelTexel.y));
  vec4 by2 = texture2D(u_lumB, uvB - vec2(0.0, u_levelTexel.y));
  err += abs(ay2.r - by2.r) * 0.65 + (abs(ay2.g - by2.g) + abs(ay2.b - by2.b)) * 0.35;

  return err * 0.2;
}

void main() {
  vec2 baseEncoded = texture2D(u_prevFlow, v_uv).rg;
  vec2 baseFlow = (baseEncoded - 0.5) * (2.0 * u_maxFlowPx);

  vec2 bestFlow = vec2(0.0);
  float bestErr = patchError(v_uv, v_uv);

  for (int iy = -2; iy <= 2; iy++) {
    for (int ix = -2; ix <= 2; ix++) {
      vec2 cand = clamp(
        baseFlow + vec2(float(ix), float(iy)) * u_step1Px,
        vec2(-u_maxFlowPx),
        vec2(u_maxFlowPx)
      );
      vec2 uvB = clamp(v_uv + cand / u_baseSize, vec2(0.002), vec2(0.998));
      float e = patchError(v_uv, uvB) + 0.00025 * (length(cand) / max(1.0, u_maxFlowPx));
      if (e < bestErr) {
        bestErr = e;
        bestFlow = cand;
      }
    }
  }

  vec2 midFlow = bestFlow;
  for (int iy = -1; iy <= 1; iy++) {
    for (int ix = -1; ix <= 1; ix++) {
      vec2 cand = clamp(
        midFlow + vec2(float(ix), float(iy)) * u_step2Px,
        vec2(-u_maxFlowPx),
        vec2(u_maxFlowPx)
      );
      vec2 uvB = clamp(v_uv + cand / u_baseSize, vec2(0.002), vec2(0.998));
      float e = patchError(v_uv, uvB) + 0.00025 * (length(cand) / max(1.0, u_maxFlowPx));
      if (e < bestErr) {
        bestErr = e;
        bestFlow = cand;
      }
    }
  }

  vec2 encoded = clamp(bestFlow / (2.0 * u_maxFlowPx) + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(encoded, clamp(bestErr, 0.0, 1.0), 1.0);
}
`;

const SMOOTH_CONSISTENCY_FRAG = `
${PRECISION_HEADER}
varying vec2 v_uv;
uniform sampler2D u_flowSelf;
uniform sampler2D u_flowOther;
uniform sampler2D u_lumSelf;
uniform vec2 u_flowSize;
uniform float u_maxFlowPx;

void main() {
  vec2 tx = 1.0 / u_flowSize;
  float centerLum = texture2D(u_lumSelf, v_uv).r;
  vec2 sumFlow = vec2(0.0);
  float sumWeight = 0.0;
  float selfResid = texture2D(u_flowSelf, v_uv).b;

  for (int iy = -1; iy <= 1; iy++) {
    for (int ix = -1; ix <= 1; ix++) {
      vec2 nUv = clamp(v_uv + vec2(float(ix), float(iy)) * tx, vec2(0.002), vec2(0.998));
      vec4 nSample = texture2D(u_flowSelf, nUv);
      vec2 nFlow = (nSample.rg - 0.5) * (2.0 * u_maxFlowPx);
      float nLum = texture2D(u_lumSelf, nUv).r;
      float w = exp(-abs(nLum - centerLum) * 28.0) * (1.0 - nSample.b * 0.45);
      sumFlow += nFlow * w;
      sumWeight += w;
    }
  }

  vec2 smoothFlow = sumFlow / max(0.0001, sumWeight);
  vec2 targetUv = clamp(v_uv + smoothFlow / u_flowSize, vec2(0.002), vec2(0.998));
  vec2 otherEncoded = texture2D(u_flowOther, targetUv).rg;
  vec2 otherFlow = (otherEncoded - 0.5) * (2.0 * u_maxFlowPx);

  float fbErr = length(smoothFlow + otherFlow);
  float tol = max(3.5, length(smoothFlow) * 0.35 + 2.5);
  float conf = clamp(1.0 - fbErr / tol, 0.0, 1.0);

  vec2 encoded = clamp(smoothFlow / (2.0 * u_maxFlowPx) + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(encoded, conf, clamp(selfResid, 0.0, 1.0));
}
`;

const DIAG_FRAG = `
${PRECISION_HEADER}
varying vec2 v_uv;
uniform sampler2D u_tex0;
uniform sampler2D u_tex1;
uniform sampler2D u_flow01;
uniform sampler2D u_flow10;
uniform vec2 u_flowSize;
uniform float u_maxFlowPx;

float calcLuma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec2 unpackFlow(vec4 f) {
  return (f.rg - 0.5) * (2.0 * u_maxFlowPx);
}

float evalCandErr(vec2 candPx) {
  vec2 flowUv = candPx / u_flowSize;
  vec2 uv0 = clamp(v_uv - 0.5 * flowUv, vec2(0.002), vec2(0.998));
  vec2 uv1 = clamp(v_uv + 0.5 * flowUv, vec2(0.002), vec2(0.998));
  vec3 c0 = texture2D(u_tex0, uv0).rgb;
  vec3 c1 = texture2D(u_tex1, uv1).rgb;
  return length(c0 - c1) * 0.57735;
}

void main() {
  vec4 f01 = texture2D(u_flow01, v_uv);
  vec4 f10 = texture2D(u_flow10, v_uv);
  vec2 v01 = unpackFlow(f01);
  vec2 v10 = unpackFlow(f10);

  float rawLum0 = calcLuma(texture2D(u_tex0, v_uv).rgb);
  float rawLum1 = calcLuma(texture2D(u_tex1, v_uv).rgb);
  float rawDiff = abs(rawLum0 - rawLum1);

  float occl = 1.0 - min(f01.b, f10.b);

  vec2 vMid = 0.5 * (v01 - v10);
  vec2 vPush0 = unpackFlow(texture2D(u_flow01, clamp(v_uv - 0.5 * v01 / u_flowSize, vec2(0.002), vec2(0.998))));
  vec2 vPush1 = -unpackFlow(texture2D(u_flow10, clamp(v_uv + 0.5 * v10 / u_flowSize, vec2(0.002), vec2(0.998))));

  float bestErr = evalCandErr(vec2(0.0));
  vec2 bestFlow = vec2(0.0);

  float e1 = evalCandErr(v01);
  if (e1 < bestErr) { bestErr = e1; bestFlow = v01; }
  float e2 = evalCandErr(-v10);
  if (e2 < bestErr) { bestErr = e2; bestFlow = -v10; }
  float e3 = evalCandErr(vMid);
  if (e3 < bestErr) { bestErr = e3; bestFlow = vMid; }
  float e4 = evalCandErr(vPush0);
  if (e4 < bestErr) { bestErr = e4; bestFlow = vPush0; }
  float e5 = evalCandErr(vPush1);
  if (e5 < bestErr) { bestErr = e5; bestFlow = vPush1; }

  float motionMag = clamp(length(bestFlow) / max(1.0, u_maxFlowPx), 0.0, 1.0);
  gl_FragColor = vec4(rawDiff, occl, clamp(bestErr, 0.0, 1.0), motionMag);
}
`;

const WARP_SYNTH_FRAG = `
${PRECISION_HEADER}
varying vec2 v_uv;
uniform sampler2D u_tex0;
uniform sampler2D u_tex1;
uniform sampler2D u_flow01;
uniform sampler2D u_flow10;
uniform vec2 u_flowSize;
uniform vec2 u_texSize;
uniform float u_maxFlowPx;
uniform float u_alpha;

vec2 unpackFlow(vec4 f) {
  return (f.rg - 0.5) * (2.0 * u_maxFlowPx);
}

float evalBilateralPatch(vec2 candPx) {
  vec2 flowUv = candPx / u_flowSize;
  vec2 uv0 = clamp(v_uv - u_alpha * flowUv, vec2(0.002), vec2(0.998));
  vec2 uv1 = clamp(v_uv + (1.0 - u_alpha) * flowUv, vec2(0.002), vec2(0.998));
  vec2 tx = 1.0 / max(u_texSize, vec2(1.0));

  vec3 a0 = texture2D(u_tex0, uv0).rgb;
  vec3 b0 = texture2D(u_tex1, uv1).rgb;
  float d = length(a0 - b0);

  vec3 ax1 = texture2D(u_tex0, clamp(uv0 + vec2(tx.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 bx1 = texture2D(u_tex1, clamp(uv1 + vec2(tx.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  d += length(ax1 - bx1) * 0.45;

  vec3 ax2 = texture2D(u_tex0, clamp(uv0 - vec2(tx.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 bx2 = texture2D(u_tex1, clamp(uv1 - vec2(tx.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  d += length(ax2 - bx2) * 0.45;

  vec3 ay1 = texture2D(u_tex0, clamp(uv0 + vec2(0.0, tx.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 by1 = texture2D(u_tex1, clamp(uv1 + vec2(0.0, tx.y), vec2(0.001), vec2(0.999))).rgb;
  d += length(ay1 - by1) * 0.45;

  vec3 ay2 = texture2D(u_tex0, clamp(uv0 - vec2(0.0, tx.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 by2 = texture2D(u_tex1, clamp(uv1 - vec2(0.0, tx.y), vec2(0.001), vec2(0.999))).rgb;
  d += length(ay2 - by2) * 0.45;

  return d * 0.357 + 0.0002 * (length(candPx) / max(1.0, u_maxFlowPx));
}

vec3 sampleCrisp(sampler2D tex, vec2 uv, vec2 texel, float motionAmt) {
  vec3 c = texture2D(tex, uv).rgb;
  if (motionAmt < 0.06) return c;
  vec3 n = texture2D(tex, clamp(uv - vec2(0.0, texel.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 s = texture2D(tex, clamp(uv + vec2(0.0, texel.y), vec2(0.001), vec2(0.999))).rgb;
  vec3 w = texture2D(tex, clamp(uv - vec2(texel.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 e = texture2D(tex, clamp(uv + vec2(texel.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
  vec3 lo = min(c, min(min(n, s), min(w, e)));
  vec3 hi = max(c, max(max(n, s), max(w, e)));
  vec3 avg4 = (n + s + w + e) * 0.25;
  vec3 boosted = c + (c - avg4) * (0.28 * motionAmt);
  return clamp(boosted, lo, hi);
}

void main() {
  vec4 f01 = texture2D(u_flow01, v_uv);
  vec4 f10 = texture2D(u_flow10, v_uv);
  vec2 v01 = unpackFlow(f01);
  vec2 v10 = unpackFlow(f10);
  float c0 = f01.b;
  float c1 = f10.b;

  // Multi-candidate bilateral motion selection at intermediate timestamp t = u_alpha
  vec2 vSym = 0.5 * (v01 - v10);
  vec2 vPush0 = unpackFlow(
    texture2D(u_flow01, clamp(v_uv - u_alpha * (v01 / u_flowSize), vec2(0.002), vec2(0.998)))
  );
  vec2 vPush1 = -unpackFlow(
    texture2D(u_flow10, clamp(v_uv + (1.0 - u_alpha) * (v10 / u_flowSize), vec2(0.002), vec2(0.998)))
  );

  vec2 bestFlow = vec2(0.0);
  float bestErr = evalBilateralPatch(vec2(0.0));

  float e1 = evalBilateralPatch(v01);
  if (e1 < bestErr) { bestErr = e1; bestFlow = v01; }

  float e2 = evalBilateralPatch(-v10);
  if (e2 < bestErr) { bestErr = e2; bestFlow = -v10; }

  float e3 = evalBilateralPatch(vSym);
  if (e3 < bestErr) { bestErr = e3; bestFlow = vSym; }

  float e4 = evalBilateralPatch(vPush0);
  if (e4 < bestErr) { bestErr = e4; bestFlow = vPush0; }

  float e5 = evalBilateralPatch(vPush1);
  if (e5 < bestErr) { bestErr = e5; bestFlow = vPush1; }

  // Native-resolution sub-pixel refinement to eliminate 1-2px coarse flow blur
  vec2 texel = 1.0 / max(u_texSize, vec2(1.0));
  vec2 oneOutPxInFlow = u_flowSize * texel;
  vec2 coarseBase = bestFlow;
  for (int ry = -1; ry <= 1; ry++) {
    for (int rx = -1; rx <= 1; rx++) {
      if (rx == 0 && ry == 0) continue;
      vec2 cand = coarseBase + vec2(float(rx), float(ry)) * (oneOutPxInFlow * 0.9);
      float er = evalBilateralPatch(cand);
      if (er < bestErr) {
        bestErr = er;
        bestFlow = cand;
      }
    }
  }

  vec2 refineBase = bestFlow;
  float sStep = 0.42;
  vec2 sub0 = refineBase + vec2(sStep * oneOutPxInFlow.x, 0.0);
  if (evalBilateralPatch(sub0) < bestErr) { bestErr = evalBilateralPatch(sub0); bestFlow = sub0; }
  vec2 sub1 = refineBase - vec2(sStep * oneOutPxInFlow.x, 0.0);
  if (evalBilateralPatch(sub1) < bestErr) { bestErr = evalBilateralPatch(sub1); bestFlow = sub1; }
  vec2 sub2 = refineBase + vec2(0.0, sStep * oneOutPxInFlow.y);
  if (evalBilateralPatch(sub2) < bestErr) { bestErr = evalBilateralPatch(sub2); bestFlow = sub2; }
  vec2 sub3 = refineBase - vec2(0.0, sStep * oneOutPxInFlow.y);
  if (evalBilateralPatch(sub3) < bestErr) { bestFlow = sub3; }

  vec2 flowUv = bestFlow / u_flowSize;
  vec2 uv0 = clamp(v_uv - u_alpha * flowUv, vec2(0.001), vec2(0.999));
  vec2 uv1 = clamp(v_uv + (1.0 - u_alpha) * flowUv, vec2(0.001), vec2(0.999));

  float motionAmt = smoothstep(0.05, 0.5, length(bestFlow * (u_texSize / u_flowSize)));
  vec3 col0 = sampleCrisp(u_tex0, uv0, texel, motionAmt);
  vec3 col1 = sampleCrisp(u_tex1, uv1, texel, motionAmt);

  // Smooth-motion-preserving occlusion gate (no staircase freeze on 0.25x, no 50% ghost on 0.5x)
  float rgbDiff = length(col0 - col1) * 0.57735;
  float disagreement = smoothstep(0.085, 0.23, rgbDiff);
  float sharpness = mix(1.0, 3.2, disagreement);
  float occlBias = clamp((c1 - c0) * 0.52, -0.45, 0.45) * disagreement;
  float midTie =
    (u_alpha >= 0.5 ? 0.35 : -0.35) * disagreement * max(0.0, 1.0 - abs(c1 - c0) * 5.0);
  float t = clamp((u_alpha + occlBias + midTie - 0.5) * sharpness + 0.5, 0.0, 1.0);

  gl_FragColor = vec4(mix(col0, col1, t), 1.0);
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

function linkProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Cannot create WebGL program');
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || '';
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  return prog;
}

interface TextureTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
}

export class WebGLOpticalFlowInterpolator {
  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private posBuf: WebGLBuffer | null = null;
  private uvBuf: WebGLBuffer | null = null;

  private lumaGradProg: WebGLProgram | null = null;
  private coarsePyrProg: WebGLProgram | null = null;
  private refinePyrProg: WebGLProgram | null = null;
  private smoothProg: WebGLProgram | null = null;
  private diagProg: WebGLProgram | null = null;
  private warpProg: WebGLProgram | null = null;

  private texFrame0: WebGLTexture | null = null;
  private texFrame1: WebGLTexture | null = null;

  private flowW0 = 0;
  private flowH0 = 0;
  private flowW1 = 0;
  private flowH1 = 0;
  private flowW2 = 0;
  private flowH2 = 0;

  private lum0L0: TextureTarget | null = null;
  private lum1L0: TextureTarget | null = null;
  private lum0L1: TextureTarget | null = null;
  private lum1L1: TextureTarget | null = null;
  private lum0L2: TextureTarget | null = null;
  private lum1L2: TextureTarget | null = null;

  private flowTmpL2: TextureTarget | null = null;
  private flowTmpL1: TextureTarget | null = null;
  private flow01Raw: TextureTarget | null = null;
  private flow10Raw: TextureTarget | null = null;
  private flow01Smooth: TextureTarget | null = null;
  private flow10Smooth: TextureTarget | null = null;

  private diagTarget: TextureTarget | null = null;
  private readonly diagW = 64;
  private readonly diagH = 36;
  private diagPixels: Uint8Array | null = null;

  private cachedPairKey: string | null = null;
  private cachedDiag: PairFlowDiagnostics | null = null;
  private contextFailed = false;

  static isSupported(): boolean {
    if (typeof WebGLRenderingContext === 'undefined') return false;
    return typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined';
  }

  private ensureContext(outW: number, outH: number): boolean {
    if (this.contextFailed) return false;
    const w = Math.max(2, Math.round(outW));
    const h = Math.max(2, Math.round(outH));

    if (!this.canvas) {
      if (typeof OffscreenCanvas !== 'undefined') {
        this.canvas = new OffscreenCanvas(w, h);
      } else if (typeof document !== 'undefined') {
        const el = document.createElement('canvas');
        el.width = w;
        el.height = h;
        this.canvas = el;
      } else {
        this.contextFailed = true;
        return false;
      }
    } else if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    if (this.gl && this.warpProg) {
      return true;
    }

    try {
      const gl = this.canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      }) as WebGLRenderingContext | null;
      if (!gl) {
        this.contextFailed = true;
        return false;
      }
      this.gl = gl;

      this.lumaGradProg = linkProgram(gl, VERT_SRC, LUMA_GRAD_FRAG);
      this.coarsePyrProg = linkProgram(gl, VERT_SRC, COARSE_PYR_FLOW_FRAG);
      this.refinePyrProg = linkProgram(gl, VERT_SRC, REFINE_PYR_FLOW_FRAG);
      this.smoothProg = linkProgram(gl, VERT_SRC, SMOOTH_CONSISTENCY_FRAG);
      this.diagProg = linkProgram(gl, VERT_SRC, DIAG_FRAG);
      this.warpProg = linkProgram(gl, VERT_SRC, WARP_SYNTH_FRAG);

      this.posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );

      this.uvBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
        gl.STATIC_DRAW
      );

      this.texFrame0 = this.createEmptyTexture(gl);
      this.texFrame1 = this.createEmptyTexture(gl);
      this.diagTarget = this.createRenderTarget(gl, this.diagW, this.diagH);
      this.diagPixels = new Uint8Array(this.diagW * this.diagH * 4);
      return true;
    } catch {
      this.contextFailed = true;
      this.dispose();
      return false;
    }
  }

  private createEmptyTexture(gl: WebGLRenderingContext): WebGLTexture {
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  private createRenderTarget(
    gl: WebGLRenderingContext,
    width: number,
    height: number
  ): TextureTarget {
    const tex = this.createEmptyTexture(gl);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error('Failed to create framebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, width, height };
  }

  private deleteTarget(gl: WebGLRenderingContext, target: TextureTarget | null): void {
    if (!target) return;
    try {
      gl.deleteFramebuffer(target.fbo);
    } catch {
      // ignore
    }
    try {
      gl.deleteTexture(target.tex);
    } catch {
      // ignore
    }
  }

  private disposePyramidTargets(gl: WebGLRenderingContext): void {
    this.deleteTarget(gl, this.lum0L0);
    this.deleteTarget(gl, this.lum1L0);
    this.deleteTarget(gl, this.lum0L1);
    this.deleteTarget(gl, this.lum1L1);
    this.deleteTarget(gl, this.lum0L2);
    this.deleteTarget(gl, this.lum1L2);
    this.deleteTarget(gl, this.flowTmpL2);
    this.deleteTarget(gl, this.flowTmpL1);
    this.deleteTarget(gl, this.flow01Raw);
    this.deleteTarget(gl, this.flow10Raw);
    this.deleteTarget(gl, this.flow01Smooth);
    this.deleteTarget(gl, this.flow10Smooth);
    this.lum0L0 = null;
    this.lum1L0 = null;
    this.lum0L1 = null;
    this.lum1L1 = null;
    this.lum0L2 = null;
    this.lum1L2 = null;
    this.flowTmpL2 = null;
    this.flowTmpL1 = null;
    this.flow01Raw = null;
    this.flow10Raw = null;
    this.flow01Smooth = null;
    this.flow10Smooth = null;
  }

  private ensureFlowTargets(srcW: number, srcH: number): void {
    const gl = this.gl;
    if (!gl) return;
    const maxFlowSide = 480;
    const scale = Math.min(1, maxFlowSide / Math.max(srcW, srcH, 1));
    const fw0 = Math.max(64, Math.round((srcW * scale) / 4) * 4);
    const fh0 = Math.max(48, Math.round((srcH * scale) / 4) * 4);

    if (this.flowW0 === fw0 && this.flowH0 === fh0 && this.lum0L0) {
      return;
    }

    this.disposePyramidTargets(gl);

    const fw1 = Math.max(32, Math.round(fw0 / 2));
    const fh1 = Math.max(24, Math.round(fh0 / 2));
    const fw2 = Math.max(16, Math.round(fw0 / 4));
    const fh2 = Math.max(12, Math.round(fh0 / 4));

    this.flowW0 = fw0;
    this.flowH0 = fh0;
    this.flowW1 = fw1;
    this.flowH1 = fh1;
    this.flowW2 = fw2;
    this.flowH2 = fh2;

    this.lum0L0 = this.createRenderTarget(gl, fw0, fh0);
    this.lum1L0 = this.createRenderTarget(gl, fw0, fh0);
    this.lum0L1 = this.createRenderTarget(gl, fw1, fh1);
    this.lum1L1 = this.createRenderTarget(gl, fw1, fh1);
    this.lum0L2 = this.createRenderTarget(gl, fw2, fh2);
    this.lum1L2 = this.createRenderTarget(gl, fw2, fh2);

    this.flowTmpL2 = this.createRenderTarget(gl, fw2, fh2);
    this.flowTmpL1 = this.createRenderTarget(gl, fw1, fh1);
    this.flow01Raw = this.createRenderTarget(gl, fw0, fh0);
    this.flow10Raw = this.createRenderTarget(gl, fw0, fh0);
    this.flow01Smooth = this.createRenderTarget(gl, fw0, fh0);
    this.flow10Smooth = this.createRenderTarget(gl, fw0, fh0);
  }

  private bindQuadForProgram(gl: WebGLRenderingContext, prog: WebGLProgram): void {
    gl.useProgram(prog);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const aUv = gl.getAttribLocation(prog, 'a_uv');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
  }

  private bindTextureUnit(
    gl: WebGLRenderingContext,
    prog: WebGLProgram,
    uniformName: string,
    unit: number,
    tex: WebGLTexture
  ): void {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const loc = gl.getUniformLocation(prog, uniformName);
    if (loc !== null) gl.uniform1i(loc, unit);
  }

  private computePyramidalFlow(
    gl: WebGLRenderingContext,
    lumAL2: TextureTarget,
    lumBL2: TextureTarget,
    lumAL1: TextureTarget,
    lumBL1: TextureTarget,
    lumAL0: TextureTarget,
    lumBL0: TextureTarget,
    outTarget: TextureTarget,
    maxFlowPx: number
  ): void {
    const fw0 = this.flowW0;
    const fh0 = this.flowH0;
    const fw1 = this.flowW1;
    const fh1 = this.flowH1;
    const fw2 = this.flowW2;
    const fh2 = this.flowH2;

    // Level 2 (Coarse 9x9 full-range coverage)
    const cProg = this.coarsePyrProg!;
    this.bindQuadForProgram(gl, cProg);
    gl.uniform2f(gl.getUniformLocation(cProg, 'u_baseSize'), fw0, fh0);
    gl.uniform2f(gl.getUniformLocation(cProg, 'u_levelTexel'), 1 / fw2, 1 / fh2);
    gl.uniform1f(gl.getUniformLocation(cProg, 'u_maxFlowPx'), maxFlowPx);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.flowTmpL2!.fbo);
    gl.viewport(0, 0, fw2, fh2);
    this.bindTextureUnit(gl, cProg, 'u_lumA', 0, lumAL2.tex);
    this.bindTextureUnit(gl, cProg, 'u_lumB', 1, lumBL2.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Level 1 (Medium refinement from L2 -> L1)
    const rProg = this.refinePyrProg!;
    this.bindQuadForProgram(gl, rProg);
    gl.uniform2f(gl.getUniformLocation(rProg, 'u_baseSize'), fw0, fh0);
    gl.uniform2f(gl.getUniformLocation(rProg, 'u_levelTexel'), 1 / fw1, 1 / fh1);
    gl.uniform1f(gl.getUniformLocation(rProg, 'u_maxFlowPx'), maxFlowPx);
    gl.uniform1f(gl.getUniformLocation(rProg, 'u_step1Px'), Math.max(2.5, maxFlowPx * 0.1));
    gl.uniform1f(gl.getUniformLocation(rProg, 'u_step2Px'), 1.75);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.flowTmpL1!.fbo);
    gl.viewport(0, 0, fw1, fh1);
    this.bindTextureUnit(gl, rProg, 'u_lumA', 0, lumAL1.tex);
    this.bindTextureUnit(gl, rProg, 'u_lumB', 1, lumBL1.tex);
    this.bindTextureUnit(gl, rProg, 'u_prevFlow', 2, this.flowTmpL2!.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Level 0 (Fine sub-pixel refinement from L1 -> L0)
    gl.uniform2f(gl.getUniformLocation(rProg, 'u_levelTexel'), 1 / fw0, 1 / fh0);
    gl.uniform1f(gl.getUniformLocation(rProg, 'u_step1Px'), 0.9);
    gl.uniform1f(gl.getUniformLocation(rProg, 'u_step2Px'), 0.25);
    gl.bindFramebuffer(gl.FRAMEBUFFER, outTarget.fbo);
    gl.viewport(0, 0, fw0, fh0);
    this.bindTextureUnit(gl, rProg, 'u_lumA', 0, lumAL0.tex);
    this.bindTextureUnit(gl, rProg, 'u_lumB', 1, lumBL0.tex);
    this.bindTextureUnit(gl, rProg, 'u_prevFlow', 2, this.flowTmpL1!.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  prepareSourcePair(
    pairKey: string,
    frame0: TexImageSource,
    frame1: TexImageSource,
    width: number,
    height: number
  ): PairFlowDiagnostics | null {
    if (this.cachedPairKey === pairKey && this.cachedDiag) {
      return this.cachedDiag;
    }

    if (!this.ensureContext(width, height)) {
      return null;
    }

    const gl = this.gl;
    if (!gl || !this.texFrame0 || !this.texFrame1) return null;

    try {
      this.ensureFlowTargets(width, height);
      if (
        !this.lum0L0 ||
        !this.lum1L0 ||
        !this.lum0L1 ||
        !this.lum1L1 ||
        !this.lum0L2 ||
        !this.lum1L2 ||
        !this.flowTmpL2 ||
        !this.flowTmpL1 ||
        !this.flow01Raw ||
        !this.flow10Raw ||
        !this.flow01Smooth ||
        !this.flow10Smooth ||
        !this.diagTarget
      ) {
        return null;
      }

      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texFrame0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame0);

      gl.bindTexture(gl.TEXTURE_2D, this.texFrame1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

      const fw0 = this.flowW0;
      const fh0 = this.flowH0;
      const maxFlowPx = Math.max(28, Math.min(68, Math.round(Math.max(fw0, fh0) * 0.14)));

      // 1. Build 3-level Luma + Gradient Gaussian Pyramids for Frame 0 and Frame 1
      const lgProg = this.lumaGradProg!;
      this.bindQuadForProgram(gl, lgProg);

      const buildLumaPyr = (srcTex: WebGLTexture, tL0: TextureTarget, tL1: TextureTarget, tL2: TextureTarget) => {
        gl.uniform2f(gl.getUniformLocation(lgProg, 'u_texel'), 1 / fw0, 1 / fh0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tL0.fbo);
        gl.viewport(0, 0, tL0.width, tL0.height);
        this.bindTextureUnit(gl, lgProg, 'u_tex', 0, srcTex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.uniform2f(gl.getUniformLocation(lgProg, 'u_texel'), 1 / tL1.width, 1 / tL1.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tL1.fbo);
        gl.viewport(0, 0, tL1.width, tL1.height);
        this.bindTextureUnit(gl, lgProg, 'u_tex', 0, srcTex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.uniform2f(gl.getUniformLocation(lgProg, 'u_texel'), 1 / tL2.width, 1 / tL2.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tL2.fbo);
        gl.viewport(0, 0, tL2.width, tL2.height);
        this.bindTextureUnit(gl, lgProg, 'u_tex', 0, srcTex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };

      buildLumaPyr(this.texFrame0, this.lum0L0, this.lum0L1, this.lum0L2);
      buildLumaPyr(this.texFrame1, this.lum1L0, this.lum1L1, this.lum1L2);

      // 2. Pyramidal Forward (0->1) and Backward (1->0) Flow
      this.computePyramidalFlow(
        gl,
        this.lum0L2,
        this.lum1L2,
        this.lum0L1,
        this.lum1L1,
        this.lum0L0,
        this.lum1L0,
        this.flow01Raw,
        maxFlowPx
      );
      this.computePyramidalFlow(
        gl,
        this.lum1L2,
        this.lum0L2,
        this.lum1L1,
        this.lum0L1,
        this.lum1L0,
        this.lum0L0,
        this.flow10Raw,
        maxFlowPx
      );

      // 3. Edge-aware Bilateral Smoothing + Forward-Backward Occlusion Consistency
      const sProg = this.smoothProg!;
      this.bindQuadForProgram(gl, sProg);
      gl.uniform2f(gl.getUniformLocation(sProg, 'u_flowSize'), fw0, fh0);
      gl.uniform1f(gl.getUniformLocation(sProg, 'u_maxFlowPx'), maxFlowPx);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.flow01Smooth.fbo);
      gl.viewport(0, 0, fw0, fh0);
      this.bindTextureUnit(gl, sProg, 'u_flowSelf', 0, this.flow01Raw.tex);
      this.bindTextureUnit(gl, sProg, 'u_flowOther', 1, this.flow10Raw.tex);
      this.bindTextureUnit(gl, sProg, 'u_lumSelf', 2, this.lum0L0.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.flow10Smooth.fbo);
      this.bindTextureUnit(gl, sProg, 'u_flowSelf', 0, this.flow10Raw.tex);
      this.bindTextureUnit(gl, sProg, 'u_flowOther', 1, this.flow01Raw.tex);
      this.bindTextureUnit(gl, sProg, 'u_lumSelf', 2, this.lum1L0.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // 4. Tiny 64x36 Multi-Candidate Diagnostics Readout (once per source pair)
      const dProg = this.diagProg!;
      this.bindQuadForProgram(gl, dProg);
      gl.uniform2f(gl.getUniformLocation(dProg, 'u_flowSize'), fw0, fh0);
      gl.uniform1f(gl.getUniformLocation(dProg, 'u_maxFlowPx'), maxFlowPx);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.diagTarget.fbo);
      gl.viewport(0, 0, this.diagW, this.diagH);
      this.bindTextureUnit(gl, dProg, 'u_tex0', 0, this.texFrame0);
      this.bindTextureUnit(gl, dProg, 'u_tex1', 1, this.texFrame1);
      this.bindTextureUnit(gl, dProg, 'u_flow01', 2, this.flow01Smooth.tex);
      this.bindTextureUnit(gl, dProg, 'u_flow10', 3, this.flow10Smooth.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const pix = this.diagPixels!;
      gl.readPixels(0, 0, this.diagW, this.diagH, gl.RGBA, gl.UNSIGNED_BYTE, pix);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const n = this.diagW * this.diagH;
      let sumRawDiff = 0;
      let sumOccl = 0;
      let sumWarpErr = 0;
      let sumMotion = 0;
      let highOcclCount = 0;

      for (let i = 0; i < pix.length; i += 4) {
        const rd = pix[i] / 255;
        const oc = pix[i + 1] / 255;
        const we = pix[i + 2] / 255;
        const mm = pix[i + 3] / 255;
        sumRawDiff += rd;
        sumOccl += oc;
        sumWarpErr += we;
        sumMotion += mm;
        if (oc > 0.55) highOcclCount++;
      }

      const avgRawDiff = sumRawDiff / n;
      const occlusionRatio = sumOccl / n;
      const highOcclFraction = highOcclCount / n;
      const warpError = sumWarpErr / n;
      const avgMotionMagnitude = sumMotion / n;

      // Hard scene cut heuristic
      const isSceneCut = avgRawDiff > 0.28 && warpError > 0.145;
      const sceneCutScore = Math.min(1, avgRawDiff / 0.35);

      const qualityPenalty = warpError * 1.85 + occlusionRatio * 0.55 + highOcclFraction * 0.4;
      const qualityScore = isSceneCut
        ? 0.2
        : Math.max(0.05, Math.min(1, 1 - qualityPenalty));

      const ghostingRisk: 'low' | 'medium' | 'high' =
        warpError > 0.11 || avgMotionMagnitude > 0.62
          ? 'high'
          : warpError > 0.06 || avgMotionMagnitude > 0.35
          ? 'medium'
          : 'low';

      const distortionRisk: 'low' | 'medium' | 'high' =
        highOcclFraction > 0.34 || occlusionRatio > 0.38
          ? 'high'
          : highOcclFraction > 0.18 || occlusionRatio > 0.22
          ? 'medium'
          : 'low';

      let warningReason: string | undefined;
      if (isSceneCut) {
        warningReason = 'Phát hiện chuyển cảnh đột ngột — giữ khung hình gốc tại điểm cắt.';
      } else if (ghostingRisk === 'high' || distortionRisk === 'high') {
        warningReason =
          'Cảnh chuyển động rất nhanh hoặc che khuất mạnh; nên kiểm tra hoặc chuyển Slow Motion thường nếu thấy bóng mờ.';
      }

      const diag: PairFlowDiagnostics = {
        pairKey,
        isSceneCut,
        sceneCutScore,
        occlusionRatio: Number(occlusionRatio.toFixed(3)),
        warpError: Number(warpError.toFixed(3)),
        avgMotionMagnitude: Number(avgMotionMagnitude.toFixed(3)),
        qualityScore: Number(qualityScore.toFixed(3)),
        ghostingRisk,
        distortionRisk,
        warningReason,
      };

      this.cachedPairKey = pairKey;
      this.cachedDiag = diag;
      return diag;
    } catch {
      this.contextFailed = true;
      return null;
    }
  }

  interpolateToCanvas(
    alpha: number,
    outWidth: number,
    outHeight: number
  ): OffscreenCanvas | HTMLCanvasElement | null {
    if (this.contextFailed || !this.gl || !this.canvas || !this.warpProg) return null;
    if (!this.cachedDiag || this.cachedDiag.isSceneCut) return null;
    if (
      !this.texFrame0 ||
      !this.texFrame1 ||
      !this.flow01Smooth ||
      !this.flow10Smooth
    ) {
      return null;
    }

    const gl = this.gl;
    const w = Math.max(2, Math.round(outWidth));
    const h = Math.max(2, Math.round(outHeight));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    try {
      const fw0 = this.flowW0;
      const fh0 = this.flowH0;
      const maxFlowPx = Math.max(28, Math.min(68, Math.round(Math.max(fw0, fh0) * 0.14)));

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);

      const wProg = this.warpProg;
      this.bindQuadForProgram(gl, wProg);
      gl.uniform2f(gl.getUniformLocation(wProg, 'u_flowSize'), fw0, fh0);
      gl.uniform2f(gl.getUniformLocation(wProg, 'u_texSize'), w, h);
      gl.uniform1f(gl.getUniformLocation(wProg, 'u_maxFlowPx'), maxFlowPx);
      gl.uniform1f(gl.getUniformLocation(wProg, 'u_alpha'), Math.max(0, Math.min(1, alpha)));

      this.bindTextureUnit(gl, wProg, 'u_tex0', 0, this.texFrame0);
      this.bindTextureUnit(gl, wProg, 'u_tex1', 1, this.texFrame1);
      this.bindTextureUnit(gl, wProg, 'u_flow01', 2, this.flow01Smooth.tex);
      this.bindTextureUnit(gl, wProg, 'u_flow10', 3, this.flow10Smooth.tex);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return this.canvas;
    } catch {
      this.contextFailed = true;
      return null;
    }
  }

  getLastDiagnostics(): PairFlowDiagnostics | null {
    return this.cachedDiag;
  }

  dispose(): void {
    const gl = this.gl;
    if (gl) {
      const progs = [
        this.lumaGradProg,
        this.coarsePyrProg,
        this.refinePyrProg,
        this.smoothProg,
        this.diagProg,
        this.warpProg,
      ];
      for (const p of progs) {
        if (p) {
          try {
            gl.deleteProgram(p);
          } catch {
            // ignore
          }
        }
      }
      if (this.posBuf) {
        try {
          gl.deleteBuffer(this.posBuf);
        } catch {
          // ignore
        }
      }
      if (this.uvBuf) {
        try {
          gl.deleteBuffer(this.uvBuf);
        } catch {
          // ignore
        }
      }
      if (this.texFrame0) {
        try {
          gl.deleteTexture(this.texFrame0);
        } catch {
          // ignore
        }
      }
      if (this.texFrame1) {
        try {
          gl.deleteTexture(this.texFrame1);
        } catch {
          // ignore
        }
      }
      this.disposePyramidTargets(gl);
      this.deleteTarget(gl, this.diagTarget);

      try {
        const loseExt = gl.getExtension('WEBGL_lose_context');
        loseExt?.loseContext();
      } catch {
        // ignore
      }
    }

    this.gl = null;
    this.canvas = null;
    this.lumaGradProg = null;
    this.coarsePyrProg = null;
    this.refinePyrProg = null;
    this.smoothProg = null;
    this.diagProg = null;
    this.warpProg = null;
    this.posBuf = null;
    this.uvBuf = null;
    this.texFrame0 = null;
    this.texFrame1 = null;
    this.diagTarget = null;
    this.diagPixels = null;
    this.cachedPairKey = null;
    this.cachedDiag = null;
    this.flowW0 = 0;
    this.flowH0 = 0;
    this.flowW1 = 0;
    this.flowH1 = 0;
    this.flowW2 = 0;
    this.flowH2 = 0;
  }
}

function makeScratchCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return el;
}

/**
 * Lightweight pre-flight quality probe for a clip's Slow Motion segment.
 * Streams 4-5 consecutive sample pairs on a small 320x180 grid without holding video in RAM.
 */
export async function analyzeClipSlowMotionFeasibility(params: {
  blob: Blob;
  sourceFps?: number;
  isVfr?: boolean;
  inPoint: number;
  outPoint: number;
  speed: number;
  signal?: AbortSignal;
}): Promise<SlowMotionQualityReport> {
  const { blob, inPoint, outPoint, speed, signal } = params;
  let sourceFps = normalizeSourceFps(params.sourceFps);
  let isVfr = Boolean(params.isVfr);

  const span = Math.max(0.25, outPoint - inPoint);
  const sampleFractions = [0.15, 0.38, 0.62, 0.85];

  let input: Input | null = null;
  const interpolator = new WebGLOpticalFlowInterpolator();

  const w = 320;
  const h = 180;
  const c0 = makeScratchCanvas(w, h);
  const c1 = makeScratchCanvas(w, h);
  const ctx0 = c0.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  const ctx1 = c1.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;

  let sceneCutsDetected = 0;
  let occlusionSum = 0;
  let warpErrSum = 0;
  let qualitySum = 0;
  let analyzedPairs = 0;
  let highGhostPairs = 0;
  let highDistortPairs = 0;

  try {
    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(blob),
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack || signal?.aborted) {
      throw new Error('Không thể đọc luồng video để đánh giá.');
    }

    if (!params.sourceFps) {
      const metrics = await videoTrack
        .computeFrameRateMetrics({ targetPacketCount: 150 })
        .catch(() => null);
      if (metrics) {
        const candidate =
          metrics.underlyingFrameRate ?? metrics.bestGuessFrameRate ?? metrics.averageFrameRate;
        if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 1 && candidate <= 240) {
          sourceFps = normalizeSourceFps(candidate);
        }
        isVfr = !metrics.frameRateIsConstant && metrics.underlyingFrameRate === null;
      }
    }

    const dur = await videoTrack.computeDuration().catch(() => outPoint);
    const maxTs = typeof dur === 'number' && dur > 0 ? dur : outPoint;
    const frameStep = 1 / Math.max(12, sourceFps);

    const sink = new VideoSampleSink(videoTrack, {
      hardwareAcceleration: 'prefer-hardware',
    });

    if (ctx0 && ctx1 && WebGLOpticalFlowInterpolator.isSupported()) {
      for (let i = 0; i < sampleFractions.length; i++) {
        if (signal?.aborted) break;
        const t0 = Math.max(
          0,
          Math.min(maxTs - frameStep * 2, inPoint + span * sampleFractions[i])
        );
        let s0: VideoSample | null = null;
        let s1: VideoSample | null = null;
        try {
          const it = sink.samples(t0, Math.min(maxTs, t0 + frameStep * 2.5));
          const r0 = await it.next();
          if (!r0.done) s0 = r0.value;
          const r1 = await it.next();
          if (!r1.done) s1 = r1.value;
          await it.return().catch(() => {});

          if (s0 && s1) {
            s0.draw(ctx0, 0, 0, w, h);
            s1.draw(ctx1, 0, 0, w, h);
            const diag = interpolator.prepareSourcePair(
              `probe_${i}_${s0.timestamp.toFixed(4)}`,
              c0,
              c1,
              w,
              h
            );
            if (diag) {
              analyzedPairs++;
              if (diag.isSceneCut) sceneCutsDetected++;
              occlusionSum += diag.occlusionRatio;
              warpErrSum += diag.warpError;
              qualitySum += diag.qualityScore;
              if (diag.ghostingRisk === 'high') highGhostPairs++;
              if (diag.distortionRisk === 'high') highDistortPairs++;
            }
          }
        } finally {
          try {
            s0?.close();
          } catch {
            // ignore
          }
          try {
            s1?.close();
          } catch {
            // ignore
          }
        }
      }
    }
  } catch {
    // Graceful report even if sink probe fails
  } finally {
    interpolator.dispose();
    try {
      input?.dispose();
    } catch {
      // ignore
    }
  }

  const finalTargetFps = computeDynamicSlowMotionTargetFps(sourceFps, speed, 'optical_flow');
  const avgOcclusion = analyzedPairs > 0 ? occlusionSum / analyzedPairs : 0.08;
  const avgWarpErr = analyzedPairs > 0 ? warpErrSum / analyzedPairs : 0.04;
  const avgQuality = analyzedPairs > 0 ? qualitySum / analyzedPairs : 0.85;

  const ghostingRisk: 'low' | 'medium' | 'high' =
    highGhostPairs >= 2 || avgWarpErr > 0.11
      ? 'high'
      : highGhostPairs >= 1 || avgWarpErr > 0.06
      ? 'medium'
      : 'low';

  const distortionRisk: 'low' | 'medium' | 'high' =
    highDistortPairs >= 2 || avgOcclusion > 0.34
      ? 'high'
      : highDistortPairs >= 1 || avgOcclusion > 0.2
      ? 'medium'
      : 'low';

  const recommendedMode: SlowMotionMode =
    ghostingRisk === 'high' || distortionRisk === 'high' || avgQuality < 0.55
      ? 'standard'
      : 'optical_flow';

  const warningParts: string[] = [];
  if (isVfr) {
    warningParts.push('Video có tốc độ khung hình biến thiên (VFR)');
  }
  if (ghostingRisk === 'high') {
    warningParts.push('Chuyển động nhanh có thể gây bóng mờ ở 1 số khung trung gian');
  }
  if (distortionRisk === 'high') {
    warningParts.push('Có vật thể che khuất/cắt ngang mạnh dễ làm méo biên');
  }
  if (sceneCutsDetected > 0) {
    warningParts.push(`Phát hiện ${sceneCutsDetected} điểm cắt cảnh (tự giữ khung sắc nét tại điểm cắt)`);
  }

  return {
    sourceFps,
    targetFps: finalTargetFps,
    isVfr,
    qualityScore: Number(avgQuality.toFixed(2)),
    ghostingRisk,
    distortionRisk,
    occlusionRatio: Number(avgOcclusion.toFixed(2)),
    sceneCutsDetected,
    recommendedMode,
    warningMessage: warningParts.length > 0 ? `${warningParts.join('. ')}.` : undefined,
    checkedAt: Date.now(),
  };
}
