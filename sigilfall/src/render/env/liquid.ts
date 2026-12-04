/**
 * Animated liquids.
 *
 *  - waterSurface: a grid clipped to where the terrain dips below the water line. Each
 *    vertex knows its depth (water level − terrain height), which drives the shallow→deep
 *    colour ramp and shoreline foam; normals come from two scrolling noise layers for
 *    fresnel sky reflection and a sun glint. Optional bioluminescent glow (marsh).
 *  - flowRibbon: a strip along a path whose UVs run along/across the flow. Used for lava
 *    rivers (advected crust plates with glowing seams, cooler banks), rift energy streams
 *    and falls of light. HDR output feeds the bloom pass.
 */
import * as THREE from 'three';
import type { EnvUniforms } from './materials';
import type { HeightFn } from './terrain';

const W_VERT = /* glsl */ `
attribute float aDepth;
varying float vDepth;
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vDepth = aDepth;
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const W_FRAG = /* glsl */ `
uniform float uTime, uDepthScale, uRefl, uSpec, uFoamAmt, uGlowAmt, uFlow;
uniform vec3 uDeep, uShallow, uSky, uFoam, uGlow, uSunCol, uSunDir;
uniform sampler2D tNoise;
varying float vDepth;
varying vec3 vW;
#include <fog_pars_fragment>
void main() {
  vec2 p = vW.xz;
  float n1 = texture2D(tNoise, p * 0.07 + uTime * vec2(0.011, 0.006) * uFlow).g;
  float n2 = texture2D(tNoise, p * 0.13 - uTime * vec2(0.008, 0.012) * uFlow).g;
  float n3 = texture2D(tNoise, p * 0.31 + uTime * vec2(0.02, -0.01) * uFlow).r;
  vec3 nrm = normalize(vec3((n1 - 0.5) * 0.22 + (n3 - 0.5) * 0.12, 1.0, (n2 - 0.5) * 0.22 - (n1 - 0.5) * 0.08));
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(V, nrm), 0.0), 3.0);
  float dep = clamp(vDepth / uDepthScale, 0.0, 1.0);
  vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 1.0, dep));
  col *= 0.92 + 0.16 * n2;
  // flowing ripple bands
  float rip = texture2D(tNoise, vec2(p.x * 0.09 - uTime * 0.03 * uFlow, p.y * 0.5)).g;
  col += uSky * smoothstep(0.62, 0.8, rip) * 0.08;
  col = mix(col, uSky, clamp(fres * uRefl, 0.0, 1.0));
  vec3 Hh = normalize(V + uSunDir);
  float sp = pow(max(dot(nrm, Hh), 0.0), 140.0);
  col += uSunCol * sp * uSpec;
  // ripple glints
  col += uSunCol * smoothstep(0.86, 0.97, n3 * n1 * 1.7) * uSpec * 0.12;
  float foamN = texture2D(tNoise, p * 0.4 + uTime * 0.015).b;
  float foam = 1.0 - smoothstep(0.0, 0.22, vDepth + (foamN - 0.5) * 0.16);
  col = mix(col, uFoam, foam * uFoamAmt);
  if (uGlowAmt > 0.0) {
    // drifting bioluminescent swirls (domain-warped), brightest along the shore
    float g1 = texture2D(tNoise, p * 0.04 + vec2(uTime * 0.004, 0.0)).r;
    float g2 = texture2D(tNoise, p * 0.1 + g1 * 0.7 - vec2(0.0, uTime * 0.008)).g;
    float g = smoothstep(0.58, 0.86, g2) * smoothstep(0.3, 0.7, g1);
    float shore = (1.0 - smoothstep(0.0, 0.4, vDepth)) * smoothstep(0.3, 0.7, g2);
    col += uGlow * (g * 0.9 + shore * 0.6 + foam * 0.35) * uGlowAmt;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}`;

export interface WaterSpec {
  x0: number; x1: number; z0: number; z1: number;
  level: number;
  res?: number;
  deep: number;
  shallow: number;
  sky: number;
  foam?: number;
  foamAmt?: number;
  glow?: number;
  glowAmt?: number;
  sunDir: [number, number, number];
  sunColor?: number;
  depthScale?: number;
  refl?: number;
  spec?: number;
  flow?: number;
}

export function waterSurface(spec: WaterSpec, height: HeightFn, u: EnvUniforms): THREE.Mesh | null {
  const res = spec.res ?? 0.6;
  const nx = Math.max(2, Math.ceil((spec.x1 - spec.x0) / res));
  const nz = Math.max(2, Math.ceil((spec.z1 - spec.z0) / res));
  const pos: number[] = [], dep: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = spec.x0 + (i / nx) * (spec.x1 - spec.x0), z = spec.z0 + (j / nz) * (spec.z1 - spec.z0);
      pos.push(x, spec.level, z);
      dep.push(spec.level - height(x, z));
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      if (Math.max(dep[a], dep[b], dep[c], dep[d]) < -0.05) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({
    vertexShader: W_VERT, fragmentShader: W_FRAG, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uDepthScale: { value: spec.depthScale ?? 1.2 },
      uRefl: { value: spec.refl ?? 0.8 },
      uSpec: { value: spec.spec ?? 3 },
      uFoamAmt: { value: spec.foamAmt ?? 0.6 },
      uGlowAmt: { value: spec.glowAmt ?? 0 },
      uFlow: { value: spec.flow ?? 1 },
      uDeep: { value: new THREE.Color(spec.deep) },
      uShallow: { value: new THREE.Color(spec.shallow) },
      uSky: { value: new THREE.Color(spec.sky) },
      uFoam: { value: new THREE.Color(spec.foam ?? 0xffffff) },
      uGlow: { value: new THREE.Color(spec.glow ?? 0x000000) },
      uSunCol: { value: new THREE.Color(spec.sunColor ?? 0xffffff) },
      uSunDir: { value: new THREE.Vector3(...spec.sunDir).normalize() },
    }]),
  });
  m.uniforms.uTime = u.uTime;
  m.uniforms.tNoise = u.tNoise;
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = false;
  return mesh;
}

// ------------------------------------------------------------------ flow ribbons
const R_VERT = /* glsl */ `
attribute vec2 aFlow; // distance along, across 0..1
varying vec2 vFlow;
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vFlow = aFlow;
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const R_FRAG = /* glsl */ `
uniform float uTime, uSpeed, uIntensity;
uniform vec3 uHot, uHot2, uCrust, uEdge;
uniform sampler2D tNoise;
varying vec2 vFlow;
varying vec3 vW;
#include <fog_pars_fragment>
void main() {
  float along = vFlow.x, across = vFlow.y;
  float ctr = 1.0 - abs(across * 2.0 - 1.0);
#if MODE == 0
  // lava: a molten core of streaks stretched along the current, cooling crust rafts that
  // drift near the banks with glowing seams between them
  float t = uTime * uSpeed;
  float n = texture2D(tNoise, vec2(along * 0.04 - t * 0.5, across * 0.6)).r;
  float n2 = texture2D(tNoise, vec2(along * 0.12 - t * 1.1, across * 1.2 + n * 0.6)).g;
  float streak = texture2D(tNoise, vec2(along * 0.025 - t * 0.9, across * 2.2 + n * 0.5)).r;
  vec4 w = texture2D(tNoise, vec2(along * 0.1 - t * 0.7, across * 0.4 + n * 0.3));
  float core = smoothstep(0.1, 0.9, ctr);
  float raft = smoothstep(0.45, 0.7, (1.0 - core) * 0.75 + w.a * 0.45 + n * 0.35 - 0.12);
  float seam = 1.0 - smoothstep(0.0, 0.07 + 0.08 * n, w.b);
  float crustAmt = raft * (1.0 - seam);
  crustAmt = max(crustAmt, 1.0 - smoothstep(0.0, 0.16, ctr));
  vec3 hot = mix(uHot, uHot2, smoothstep(0.35, 0.85, streak * 0.7 + n2 * 0.5));
  float bright = 0.7 + 0.7 * smoothstep(0.55, 0.9, streak);
  vec3 crust = uCrust * (0.6 + 0.8 * w.g);
  vec3 col = mix(hot * uIntensity * bright, crust, crustAmt);
  col += uHot * seam * raft * uIntensity * 0.45;
  col += uEdge * (1.0 - smoothstep(0.0, 0.3, ctr)) * 0.25;
#elif MODE == 1
  // energy stream (rift): bright filaments sliding along
  float t = uTime * uSpeed;
  float n = texture2D(tNoise, vec2(along * 0.07 - t * 0.6, across * 0.6)).g;
  float f = texture2D(tNoise, vec2(along * 0.18 - t * 1.4, across * 1.3 + n * 0.4)).r;
  float fil = pow(smoothstep(0.45, 1.0, f), 2.0);
  vec3 col = mix(uHot, uHot2, n) * (0.35 + fil * 1.6) * uIntensity * (0.5 + 0.5 * ctr);
  col += uEdge * (1.0 - smoothstep(0.0, 0.4, ctr)) * uIntensity * 0.5;
#else
  // falling light / water: streaks moving along, foam toward the edges
  float t = uTime * uSpeed;
  float s1 = texture2D(tNoise, vec2(across * 1.6, along * 0.06 - t)).g;
  float s2 = texture2D(tNoise, vec2(across * 3.1 + 0.3, along * 0.13 - t * 1.6)).r;
  float st = smoothstep(0.35, 0.9, s1 * 0.6 + s2 * 0.6);
  vec3 col = mix(uHot, uHot2, st) * uIntensity * (0.55 + 0.6 * st) * smoothstep(0.0, 0.25, ctr);
#endif
  gl_FragColor = vec4(col, 1.0);
#if MODE == 0
  #include <fog_fragment>
#else
  #ifdef USE_FOG
    gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth) * 0.8;
  #endif
#endif
}`;

export interface FlowSpec {
  /** centreline points (x, y, z) */
  path: Array<[number, number, number]>;
  width: number | ((t: number) => number);
  mode: 'lava' | 'energy' | 'fall';
  hot: number;
  hot2: number;
  crust?: number;
  edge?: number;
  intensity?: number;
  speed?: number;
  segments?: number;
  /** ribbon normal: 'up' lies flat, 'face' stands vertical facing +z (falls) */
  orient?: 'up' | 'face';
  additive?: boolean;
}

export function flowRibbon(spec: FlowSpec, u: EnvUniforms): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(spec.path.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const N = spec.segments ?? 80;
  const len = curve.getLength();
  const pos: number[] = [], fl: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    if (spec.orient === 'face') S.set(1, 0, 0);
    else S.set(-T.z, 0, T.x).normalize();
    const w = typeof spec.width === 'number' ? spec.width : spec.width(t);
    pos.push(P.x - S.x * w / 2, P.y - S.y * w / 2, P.z - S.z * w / 2, P.x + S.x * w / 2, P.y + S.y * w / 2, P.z + S.z * w / 2);
    fl.push(t * len, 0, t * len, 1);
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(fl, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mode = spec.mode === 'lava' ? 0 : spec.mode === 'energy' ? 1 : 2;
  const m = new THREE.ShaderMaterial({
    vertexShader: R_VERT, fragmentShader: R_FRAG, fog: true, defines: { MODE: mode },
    side: THREE.DoubleSide,
    transparent: !!spec.additive, blending: spec.additive ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !spec.additive,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uSpeed: { value: spec.speed ?? 0.06 },
      uIntensity: { value: spec.intensity ?? 3 },
      uHot: { value: new THREE.Color(spec.hot) },
      uHot2: { value: new THREE.Color(spec.hot2) },
      uCrust: { value: new THREE.Color(spec.crust ?? 0x1a0c08) },
      uEdge: { value: new THREE.Color(spec.edge ?? 0xff4010) },
    }]),
  });
  m.uniforms.uTime = u.uTime;
  m.uniforms.tNoise = u.tNoise;
  return new THREE.Mesh(g, m);
}
