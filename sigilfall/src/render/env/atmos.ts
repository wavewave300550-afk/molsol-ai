/**
 * Atmosphere layers, all animated on the GPU (zero per-frame CPU work besides one uniform):
 *
 *  - ambientParticles: THREE.Points whose motion is computed in the vertex shader from a
 *    per-particle seed and the shared time uniform — fireflies, rising motes / spores /
 *    embers, falling ash / petals / snow, twinkling sparkles.
 *  - halos: additive soft glow sprites (one draw call for every lantern, crystal and
 *    window glow in a scene).
 *  - lightShafts: additive god-ray sheets with soft edges, drifting dust streaks and slow
 *    breathing.
 *  - fogSheets: drifting noise mist layers whose alpha is pre-faded wherever the terrain
 *    approaches the sheet, so they never show a hard intersection line.
 */
import * as THREE from 'three';
import type { EnvUniforms } from './materials';
import { rng, smooth, type Rand } from './util';
import type { HeightFn } from './terrain';

const vs = new THREE.Vector2();
function trackViewHeight(obj: THREE.Object3D, u: { value: number }): void {
  obj.onBeforeRender = (r) => {
    r.getDrawingBufferSize(vs);
    u.value = vs.y;
  };
}

// ------------------------------------------------------------------ ambient particles
export type ParticleKind = 'fireflies' | 'motes' | 'embers' | 'spores' | 'ash' | 'petals' | 'snow' | 'sparkles';

export interface ParticleSpec {
  kind: ParticleKind;
  count: number;
  /** [x0, x1, y0, y1, z0, z1] */
  box: [number, number, number, number, number, number];
  color: number;
  color2?: number;
  /** world size of a particle */
  size?: number;
  speed?: number;
  /** HDR multiplier for additive kinds */
  intensity?: number;
  wiggle?: number;
  drift?: [number, number];
  seed?: number;
}

const P_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uViewH, uSize, uSpeed, uWiggle;
uniform vec3 uMin, uExt, uColA, uColB;
uniform vec2 uDrift;
varying vec3 vCol;
varying float vA;
varying float vRot;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float t = uTime * uSpeed * (0.7 + 0.6 * aSeed.w) + aSeed.x * 100.0;
  float a = 1.0;
  float life = 0.0;
  vRot = 0.0;
#if KIND == 0
  p += vec3(sin(t * 0.53 + aSeed.y * 6.28) * 1.1 + sin(t * 1.31) * 0.25, sin(t * 0.71 + aSeed.z * 6.28) * 0.4, cos(t * 0.47 + aSeed.x * 6.28) * 1.1);
  a = smoothstep(-0.3, 0.9, sin(t * 1.6 + aSeed.y * 20.0));
  vCol = mix(uColA, uColB, aSeed.z);
#elif KIND == 1
  life = fract(t * 0.05 + aSeed.y);
  p.y = uMin.y + life * uExt.y;
  p.x += sin(t * 0.9 + aSeed.z * 6.28) * uWiggle + life * uDrift.x;
  p.z += cos(t * 0.7 + aSeed.x * 6.28) * uWiggle + life * uDrift.y;
  a = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.65, 1.0, life));
  #ifdef BY_LIFE
    vCol = mix(uColA, uColB, smoothstep(0.1, 0.8, life));
  #else
    vCol = mix(uColA, uColB, aSeed.z);
  #endif
#elif KIND == 2
  life = fract(t * 0.05 + aSeed.y);
  p.y = uMin.y + (1.0 - life) * uExt.y;
  p.x += sin(t * 0.8 + aSeed.z * 6.28) * uWiggle + life * uDrift.x;
  p.z += cos(t * 0.6 + aSeed.x * 6.28) * uWiggle * 0.6 + life * uDrift.y;
  a = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.8, 1.0, life));
  vRot = t * (aSeed.z - 0.5) * 3.0 + aSeed.x * 6.28;
  vCol = mix(uColA, uColB, aSeed.z);
#else
  p.y += sin(t * 0.3 + aSeed.z * 6.28) * 0.3;
  a = pow(max(sin(t * 1.1 + aSeed.y * 30.0), 0.0), 3.0);
  vCol = mix(uColA, uColB, aSeed.z);
#endif
  vA = a;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = min(160.0, uSize * (0.5 + aSeed.w) * uViewH * projectionMatrix[1][1] * 0.5 / max(0.1, -mvPosition.z));
  vA *= smoothstep(0.6, 2.2, -mvPosition.z);
  #include <fog_vertex>
}`;

const P_FRAG = /* glsl */ `
uniform float uAlpha;
varying vec3 vCol;
varying float vA;
varying float vRot;
#include <fog_pars_fragment>
void main() {
  vec2 p = gl_PointCoord - 0.5;
#if SHAPE == 0
  float r = length(p) * 2.0;
  float a = exp(-r * r * 5.0) + exp(-r * r * 40.0) * 0.6;
  a *= 1.0 - smoothstep(0.85, 1.0, r);
  gl_FragColor = vec4(vCol * a * vA * uAlpha, 1.0);
#elif SHAPE == 1
  float c = cos(vRot), s = sin(vRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  p.x *= 1.9;
  p.y += p.x * p.x * 0.9;
  float d = length(p) * 2.0;
  float a = smoothstep(1.0, 0.75, d) * vA * uAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vCol * (0.85 + 0.3 * (0.5 - p.y)), a);
#elif SHAPE == 2
  float c = cos(vRot), s = sin(vRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float d = max(abs(p.x) * 1.4, abs(p.y)) * 2.0;
  float a = smoothstep(1.0, 0.6, d) * vA * uAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vCol, a);
#else
  float r = length(p) * 2.0;
  float cr = (smoothstep(0.12, 0.0, abs(p.x)) + smoothstep(0.12, 0.0, abs(p.y))) * smoothstep(1.0, 0.0, r);
  float a = (exp(-r * r * 12.0) + cr * 0.7) * vA * uAlpha;
  gl_FragColor = vec4(vCol * a, 1.0);
#endif
#if defined(USE_FOG) && !defined(FOG_EXP2)
  float fogF = smoothstep(fogNear, fogFar, vFogDepth);
  #if SHAPE == 0 || SHAPE == 3
    gl_FragColor.rgb *= 1.0 - fogF;
  #else
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);
  #endif
#endif
}`;

export function ambientParticles(spec: ParticleSpec, u: EnvUniforms): THREE.Points {
  const R = rng(spec.seed ?? spec.count * 31 + spec.kind.length);
  const [x0, x1, y0, y1, z0, z1] = spec.box;
  const n = spec.count;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    pos.set([x0 + R() * (x1 - x0), y0 + R() * (y1 - y0), z0 + R() * (z1 - z0)], i * 3);
    seed.set([R(), R(), R(), R()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const kindId = { fireflies: 0, motes: 1, embers: 1, spores: 1, ash: 2, petals: 2, snow: 2, sparkles: 3 }[spec.kind];
  const shape = { fireflies: 0, motes: 0, embers: 0, spores: 0, ash: 2, petals: 1, snow: 0, sparkles: 3 }[spec.kind];
  const additive = shape === 0 || shape === 3;
  const k = spec.intensity ?? (additive ? 2 : 1);
  const viewH = { value: 800 };
  const m = new THREE.ShaderMaterial({
    vertexShader: P_VERT,
    fragmentShader: P_FRAG,
    defines: { KIND: kindId, SHAPE: shape, ...(spec.kind === 'embers' ? { BY_LIFE: 1 } : {}) },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uSize: { value: spec.size ?? 0.12 },
      uSpeed: { value: spec.speed ?? 1 },
      uWiggle: { value: spec.wiggle ?? 0.4 },
      uMin: { value: new THREE.Vector3(x0, y0, z0) },
      uExt: { value: new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0) },
      uColA: { value: new THREE.Color(spec.color).multiplyScalar(additive ? k : 1) },
      uColB: { value: new THREE.Color(spec.color2 ?? spec.color).multiplyScalar(additive ? k : 1) },
      uDrift: { value: new THREE.Vector2(...(spec.drift ?? [0, 0])) },
      uAlpha: { value: 1 },
    }]),
  });
  m.uniforms.uTime = u.uTime;
  m.uniforms.uViewH = viewH;
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 5;
  trackViewHeight(p, viewH);
  return p;
}

// ------------------------------------------------------------------ halos
const H_VERT = /* glsl */ `
attribute vec3 color;
attribute float aSize;
uniform float uTime, uViewH;
varying vec3 vCol;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float ph = position.x * 1.7 + position.z * 2.3;
  vCol = color * (0.85 + 0.15 * sin(uTime * 2.0 + ph)) * smoothstep(0.5, 2.0, -mv.z);
  gl_PointSize = min(256.0, aSize * uViewH * projectionMatrix[1][1] * 0.5 / max(0.1, -mv.z));
}`;
const H_FRAG = /* glsl */ `
varying vec3 vCol;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-r * r * 4.0) * (1.0 - smoothstep(0.8, 1.0, r)) + exp(-r * r * 30.0) * 0.5;
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

export class Halos {
  private pos: number[] = [];
  private col: number[] = [];
  private size: number[] = [];
  add(x: number, y: number, z: number, color: number, size: number, intensity = 1): void {
    const c = new THREE.Color(color).multiplyScalar(intensity);
    this.pos.push(x, y, z);
    this.col.push(c.r, c.g, c.b);
    this.size.push(size);
  }
  build(u: EnvUniforms): THREE.Points | null {
    if (!this.size.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.size, 1));
    const viewH = { value: 800 };
    const m = new THREE.ShaderMaterial({
      vertexShader: H_VERT, fragmentShader: H_FRAG, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uTime: u.uTime, uViewH: viewH },
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 6;
    trackViewHeight(p, viewH);
    return p;
  }
}

// ------------------------------------------------------------------ light shafts
export interface Shaft {
  /** top centre, bottom centre */
  top: [number, number, number];
  bottom: [number, number, number];
  wTop: number;
  wBottom: number;
  color: number;
  intensity?: number;
}

const S_VERT = /* glsl */ `
attribute vec3 color;
attribute float aSeed;
varying vec2 vUv;
varying vec3 vCol;
varying float vSeed;
varying float vFade;
void main() {
  vUv = uv;
  vCol = color;
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFade = smoothstep(2.5, 7.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const S_FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D tNoise;
varying vec2 vUv;
varying vec3 vCol;
varying float vSeed;
varying float vFade;
void main() {
  float across = pow(sin(vUv.x * 3.14159), 1.6);
  float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  float streak = texture2D(tNoise, vec2(vUv.x * 1.3 + vSeed, vUv.y * 0.12 - uTime * 0.008)).g;
  float dust = texture2D(tNoise, vec2(vUv.x * 4.0 - uTime * 0.01, vUv.y * 2.0 + vSeed)).r;
  float breathe = 0.72 + 0.28 * sin(uTime * 0.45 + vSeed * 17.0);
  float a = across * along * (0.45 + 0.8 * streak) * (0.8 + 0.4 * dust) * breathe * vFade;
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

export function lightShafts(list: Shaft[], u: EnvUniforms): THREE.Mesh | null {
  if (!list.length) return null;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], seed: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), B = new THREE.Vector3(), X = new THREE.Vector3(), D = new THREE.Vector3();
  list.forEach((s, i) => {
    T.set(...s.top);
    B.set(...s.bottom);
    D.subVectors(B, T).normalize();
    X.crossVectors(D, new THREE.Vector3(0, 0, 1)).normalize();
    if (X.lengthSq() < 0.01) X.set(1, 0, 0);
    const c = new THREE.Color(s.color).multiplyScalar(s.intensity ?? 0.5);
    const b = i * 4;
    const pts = [
      T.clone().addScaledVector(X, -s.wTop / 2), T.clone().addScaledVector(X, s.wTop / 2),
      B.clone().addScaledVector(X, -s.wBottom / 2), B.clone().addScaledVector(X, s.wBottom / 2),
    ];
    for (const p of pts) pos.push(p.x, p.y, p.z);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    for (let k = 0; k < 4; k++) { col.push(c.r, c.g, c.b); seed.push(i * 0.37 + 0.11); }
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    vertexShader: S_VERT, fragmentShader: S_FRAG, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uTime: u.uTime, tNoise: u.tNoise },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 7;
  return mesh;
}

// ------------------------------------------------------------------ fog sheets
export interface FogSheet {
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  /** fade distance above terrain (soft intersection) */
  soft?: number;
  opacity?: number;
}

const F_VERT = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha;
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const F_FRAG = /* glsl */ `
uniform float uTime, uOpacity;
uniform vec3 uColor;
uniform sampler2D tNoise;
varying float vAlpha;
varying vec3 vW;
#include <fog_pars_fragment>
void main() {
  float n = texture2D(tNoise, vW.xz * 0.035 + uTime * vec2(0.006, 0.0025)).r;
  float n2 = texture2D(tNoise, vW.xz * 0.09 - uTime * vec2(0.004, 0.006)).g;
  float a = smoothstep(0.2, 0.85, n * 0.6 + n2 * 0.5) * vAlpha * uOpacity;
  gl_FragColor = vec4(uColor, a);
  #include <fog_fragment>
}`;

export function fogSheets(list: FogSheet[], color: number, u: EnvUniforms, height?: HeightFn, opacity = 0.5): THREE.Mesh | null {
  if (!list.length) return null;
  const pos: number[] = [], al: number[] = [], idx: number[] = [];
  const N = 18;
  for (const s of list) {
    const b = pos.length / 3;
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const u0 = i / N - 0.5, v0 = j / N - 0.5;
        const x = s.x + u0 * s.w, z = s.z + v0 * s.d;
        const r = Math.hypot(u0 * 2, v0 * 2);
        let a = 1 - smooth(0.45, 1.0, r);
        if (height) a *= smooth(0, s.soft ?? 0.8, s.y - height(x, z));
        pos.push(x, s.y, z);
        al.push(a * (s.opacity ?? 1));
      }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = b + j * (N + 1) + i, c = a + N + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAlpha', new THREE.Float32BufferAttribute(al, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({
    vertexShader: F_VERT, fragmentShader: F_FRAG, transparent: true, depthWrite: false, fog: true,
    side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uOpacity: { value: opacity }, uColor: { value: new THREE.Color(color) } }]),
  });
  m.uniforms.uTime = u.uTime;
  m.uniforms.tNoise = u.tNoise;
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 4;
  return mesh;
}

/** Billboard cloud puff sprites (cheap distant clouds / smoke plumes) — returns positions for an InstanceSet. */
export function cloudPuffs(R: Rand, n: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2;
    const r = Math.sqrt(R());
    out.push([cx + Math.cos(a) * r * rx, cy + (R() - 0.3) * ry, cz + Math.sin(a) * r * rz, 0.6 + R() * 0.8]);
  }
  return out;
}
