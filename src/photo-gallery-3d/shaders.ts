import * as THREE from 'three';

/**
 * Custom GLSL atmospheric depth backdrop dome/plane matching background color,
 * light color, glow level, and background blur softness.
 */
export function createAtmosphericBackdropMaterial(
  bgColorHex: string,
  lightColorHex: string,
  glowLevel: number,
  blurSoftness: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uBgColor: { value: new THREE.Color(bgColorHex) },
      uLightColor: { value: new THREE.Color(lightColorHex) },
      uGlow: { value: glowLevel },
      uSoftness: { value: blurSoftness },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBgColor;
      uniform vec3 uLightColor;
      uniform float uGlow;
      uniform float uSoftness;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 centered = vUv - vec2(0.5);
        float dist = length(centered * vec2(1.1, 1.0));
        float radial = smoothstep(0.95, 0.08, dist);
        float horizon = exp(-abs(vUv.y - 0.48) * (4.0 - uSoftness * 2.1));
        float breathe = 0.92 + 0.08 * sin(uTime * 0.7);
        vec3 col = uBgColor;
        col += uLightColor * (radial * 0.14 + horizon * 0.09) * uGlow * breathe;
        float vignette = smoothstep(1.15, 0.25, dist);
        col *= mix(0.62, 1.04, vignette);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Soft circular luminous dust particles with additive or alpha-safe blending via GLSL.
 */
export function createLightParticlesMaterial(
  lightColorHex: string,
  glowLevel: number,
  transparentCanvas = false
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: transparentCanvas ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(lightColorHex) },
      uTime: { value: 0 },
      uOpacity: {
        value: Math.min(1.0, (transparentCanvas ? 0.28 : 0.35) + glowLevel * 0.42),
      },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute float aScale;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vec3 pos = position;
        pos.y += sin(uTime * 0.45 + aPhase) * 0.18;
        pos.x += cos(uTime * 0.32 + aPhase * 1.3) * 0.14;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float distScale = 28.0 / max(1.0, -mvPos.z);
        gl_PointSize = clamp(aScale * distScale * uPixelRatio, 1.5, 22.0);
        vAlpha = 0.45 + 0.55 * sin(uTime * 1.4 + aPhase * 2.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float soft = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(uColor, soft * soft * vAlpha * uOpacity);
      }
    `,
  });
}

/**
 * Soft luminous rim halo placed slightly behind focused photo cards.
 */
export function createFocusHaloMaterial(
  lightColorHex: string,
  transparentCanvas = false
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: transparentCanvas ? THREE.NormalBlending : THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(lightColorHex) },
      uIntensity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 edge = abs(vUv - vec2(0.5)) * 2.0;
        float boxDist = max(edge.x, edge.y);
        float rim = smoothstep(1.0, 0.68, boxDist) * smoothstep(0.45, 0.88, boxDist);
        float centerSoft = smoothstep(1.05, 0.2, length(edge));
        float alpha = (rim * 0.72 + centerSoft * 0.25) * uIntensity;
        gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.85));
      }
    `,
  });
}
