/**
 * Painterly sky dome. One full-screen-ish shader pass:
 *   gradient (zenith → horizon → ground haze), sun glow with horizon brightening,
 *   optional second sun and a cratered moon, a nebula band, a drifting fbm cloud layer with
 *   silver linings, and a billowing cumulus bank along the horizon. Stars are a separate
 *   THREE.Points twinkling in the vertex shader. Both follow the camera (no parallax), so the
 *   horizon always sits at eye level like a painted backdrop.
 */
import * as THREE from 'three';
import type { EnvUniforms } from './materials';

export interface SkySpec {
  zenith: number;
  horizon: number;
  ground: number;
  /** exponent of the zenith blend (lower = more horizon colour up the sky) */
  curve?: number;
  sunDir: [number, number, number];
  sunColor: number;
  /** angular radius as 1-cos (≈ 0.0008 small … 0.004 large) */
  sunSize?: number;
  sunGlow?: number;
  sunDisc?: number;
  sun2?: { dir: [number, number, number]; color: number; size?: number; glow?: number; disc?: number };
  moon?: { dir: [number, number, number]; color: number; size?: number; glow?: number };
  clouds?: { cover: number; lit: number; shade: number; scale?: number; speed?: number; alpha?: number };
  bank?: { height: number; lit: number; shade: number; alpha?: number };
  /** nebula band: centre elevation (sin, default 0.32) and width (default 1) */
  nebula?: { a: number; b: number; strength: number; tilt?: number; center?: number; width?: number };
  /** `full` spreads stars over the whole sphere (void scenes seen from above) */
  stars?: { count: number; size?: number; color?: number; brightness?: number; full?: boolean };
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGround; uniform float uCurve;
uniform vec3 uSunDir, uSunCol; uniform float uSunSize, uSunGlow, uSunDisc;
uniform vec3 uSun2Dir, uSun2Col; uniform float uSun2Size, uSun2Glow, uSun2Disc;
uniform vec3 uMoonDir, uMoonCol; uniform float uMoonSize, uMoonGlow;
uniform vec3 uCloudLit, uCloudShade; uniform float uCloudCover, uCloudScale, uCloudSpeed, uCloudAlpha;
uniform vec3 uBankLit, uBankShade; uniform float uBankH, uBankAlpha;
uniform vec3 uNebA, uNebB; uniform float uNeb, uNebTilt, uNebC, uNebW;
uniform float uTime; uniform sampler2D tNoise;
varying vec3 vDir;

vec3 discGlow(vec3 d, vec3 dir, vec3 col, float size, float glow, float disc) {
  float c = dot(d, dir);
  float s = max(c, 0.0);
  vec3 g = col * (pow(s, 5.0) * 0.16 + pow(s, 36.0) * 0.45 + pow(s, 320.0) * 1.2) * glow;
  float edge = 1.0 - size;
  g += col * smoothstep(edge - size * 0.25, edge + size * 0.1, c) * disc;
  return g;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float up = clamp(h, 0.0, 1.0);
  float az = atan(d.x, -d.z) / 6.2831853; // seam behind the cameras (+z)
  vec3 col = mix(uHorizon, uZenith, pow(up, uCurve));
  col = mix(col, uGround, smoothstep(0.0, -0.28, h));

  // nebula band (rift / altar)
  if (uNeb > 0.0) {
    float bandY = uNebC + uNebTilt * sin(az * 6.2831853 + 0.7);
    float band = exp(-pow((h - bandY) * 2.6 / uNebW, 2.0));
    vec2 nuv = vec2(az * 3.0, h * 1.1);
    float n1 = texture2D(tNoise, nuv * 0.9 + vec2(uTime * 0.002, 0.0)).r;
    float n2 = texture2D(tNoise, nuv * 2.2 + 0.31).g;
    float n3 = texture2D(tNoise, nuv * 5.0 + 0.77).r;
    float dens = pow(clamp(n1 * 0.75 + n2 * 0.4 - 0.2, 0.0, 1.0), 1.6) * band;
    vec3 neb = mix(uNebA, uNebB, smoothstep(0.3, 0.75, n2));
    col += neb * dens * uNeb * (0.7 + 0.6 * n3);
    col *= 1.0 - band * 0.25 * smoothstep(0.55, 0.3, n1 * 0.7 + n3 * 0.3); // dark lanes
  }

  vec2 dxz = d.xz + vec2(1e-5);
  float sAz = max(dot(normalize(dxz), normalize(uSunDir.xz + vec2(1e-5))), 0.0);
  col += uSunCol * pow(sAz, 3.0) * exp(-abs(h) * 5.0) * 0.22 * uSunGlow;
  col += discGlow(d, uSunDir, uSunCol, uSunSize, uSunGlow, uSunDisc);
  if (uSun2Glow + uSun2Disc > 0.0) col += discGlow(d, uSun2Dir, uSun2Col, uSun2Size, uSun2Glow, uSun2Disc);
  if (uMoonGlow > 0.0) {
    float c = dot(d, uMoonDir);
    float edge = 1.0 - uMoonSize;
    float m = smoothstep(edge - uMoonSize * 0.08, edge + uMoonSize * 0.05, c);
    // crater mottling from the noise texture in the moon's tangent plane
    vec3 t1 = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(t1, uMoonDir);
    vec2 mp = vec2(dot(d, t1), dot(d, t2)) / sqrt(uMoonSize * 2.0);
    float cr = texture2D(tNoise, mp * 0.45 + 0.5).r * 0.6 + texture2D(tNoise, mp * 1.3).b * 0.4;
    vec3 moon = uMoonCol * (0.78 + 0.35 * cr) * (0.9 + 0.2 * mp.y);
    float s = max(c, 0.0);
    col += uMoonCol * (pow(s, 24.0) * 0.18 + pow(s, 200.0) * 0.5) * uMoonGlow;
    col = mix(col, moon * 2.2, m);
  }

  // drifting painterly cloud layer
  if (uCloudAlpha > 0.0 && h > -0.02) {
    vec2 cuv = d.xz / (max(h, 0.0) + 0.22) * uCloudScale + vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.37);
    float n = texture2D(tNoise, cuv).r * 0.62 + texture2D(tNoise, cuv * 2.3 + 0.17).g * 0.38;
    float c = smoothstep(uCloudCover, uCloudCover + 0.2, n);
    float body = smoothstep(uCloudCover + 0.02, uCloudCover + 0.42, n);
    float toward = pow(max(dot(d, uSunDir), 0.0), 3.0);
    vec3 cc = mix(uCloudLit, uCloudShade, body * 0.85);
    cc += uSunCol * toward * (1.0 - body) * 0.45 * uSunGlow;
    float fade = smoothstep(-0.02, 0.16, h);
    col = mix(col, cc, c * fade * uCloudAlpha);
  }

  // billowing cumulus bank along the horizon
  if (uBankAlpha > 0.0) {
    float b1 = texture2D(tNoise, vec2(az * 3.0, 0.21)).r;
    float b2 = texture2D(tNoise, vec2(az * 13.0, 0.63)).g;
    float b3 = texture2D(tNoise, vec2(az * 31.0, h * 2.0 + 0.4)).r;
    float top = uBankH * (0.25 + 1.0 * b1 * b1 + 0.35 * b2) + (b3 - 0.5) * uBankH * 0.18;
    float m = smoothstep(top + 0.004, top - 0.006, h);
    float lit = smoothstep(top - uBankH * 0.7, top, h);
    float puff = texture2D(tNoise, vec2(az * 22.0, h * 9.0)).g;
    vec3 bc = mix(uBankShade, uBankLit, clamp(lit * 0.85 + (puff - 0.5) * 0.35, 0.0, 1.0));
    bc += uSunCol * pow(sAz, 4.0) * lit * 0.4 * uSunGlow;
    float lowFade = smoothstep(-0.25, 0.0, h);
    col = mix(col, bc, m * uBankAlpha * lowFade);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const STAR_VERT = /* glsl */ `
attribute vec3 aStar; // size, phase, brightness
uniform float uTime, uViewH, uSize, uFull;
varying float vA;
varying float vB;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.65 + 0.35 * sin(uTime * (1.2 + aStar.y * 2.5) + aStar.y * 40.0);
  vA = aStar.z * tw * max(uFull, smoothstep(0.02, 0.28, normalize(position).y));
  vB = aStar.x;
  gl_PointSize = max(1.0, uSize * aStar.x * uViewH / 720.0);
}`;

const STAR_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
varying float vB;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  float core = smoothstep(0.5, 0.0, r);
  float cross = 0.0;
  if (vB > 1.6) cross = (smoothstep(0.07, 0.0, abs(p.x)) + smoothstep(0.07, 0.0, abs(p.y))) * smoothstep(0.5, 0.1, r) * 0.6;
  float a = (core * core + cross) * vA;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

export interface SkyBuild {
  group: THREE.Group;
}

const v3 = (a: [number, number, number]) => new THREE.Vector3(...a).normalize();
const col = (h: number, k = 1) => new THREE.Color(h).multiplyScalar(k);

export function buildSky(spec: SkySpec, u: EnvUniforms): SkyBuild {
  const group = new THREE.Group();
  group.name = 'sky';
  const R = 150;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uTime: u.uTime,
      tNoise: u.tNoise,
      uZenith: { value: col(spec.zenith) },
      uHorizon: { value: col(spec.horizon) },
      uGround: { value: col(spec.ground) },
      uCurve: { value: spec.curve ?? 0.55 },
      uSunDir: { value: v3(spec.sunDir) },
      uSunCol: { value: col(spec.sunColor) },
      uSunSize: { value: spec.sunSize ?? 0.0016 },
      uSunGlow: { value: spec.sunGlow ?? 1 },
      uSunDisc: { value: spec.sunDisc ?? 4 },
      uSun2Dir: { value: v3(spec.sun2?.dir ?? [0, 1, 0]) },
      uSun2Col: { value: col(spec.sun2?.color ?? 0) },
      uSun2Size: { value: spec.sun2?.size ?? 0.001 },
      uSun2Glow: { value: spec.sun2 ? spec.sun2.glow ?? 0.8 : 0 },
      uSun2Disc: { value: spec.sun2 ? spec.sun2.disc ?? 3 : 0 },
      uMoonDir: { value: v3(spec.moon?.dir ?? [0, 1, 0]) },
      uMoonCol: { value: col(spec.moon?.color ?? 0) },
      uMoonSize: { value: spec.moon?.size ?? 0.004 },
      uMoonGlow: { value: spec.moon ? spec.moon.glow ?? 1 : 0 },
      uCloudLit: { value: col(spec.clouds?.lit ?? 0xffffff) },
      uCloudShade: { value: col(spec.clouds?.shade ?? 0x888888) },
      uCloudCover: { value: spec.clouds?.cover ?? 0.5 },
      uCloudScale: { value: spec.clouds?.scale ?? 0.32 },
      uCloudSpeed: { value: spec.clouds?.speed ?? 0.004 },
      uCloudAlpha: { value: spec.clouds ? spec.clouds.alpha ?? 1 : 0 },
      uBankLit: { value: col(spec.bank?.lit ?? 0xffffff) },
      uBankShade: { value: col(spec.bank?.shade ?? 0x888888) },
      uBankH: { value: spec.bank?.height ?? 0.1 },
      uBankAlpha: { value: spec.bank ? spec.bank.alpha ?? 1 : 0 },
      uNebA: { value: col(spec.nebula?.a ?? 0) },
      uNebB: { value: col(spec.nebula?.b ?? 0) },
      uNeb: { value: spec.nebula?.strength ?? 0 },
      uNebTilt: { value: spec.nebula?.tilt ?? 0.12 },
      uNebC: { value: spec.nebula?.center ?? 0.32 },
      uNebW: { value: spec.nebula?.width ?? 1 },
    },
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24), mat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  dome.onBeforeRender = (_r, _s, cam) => {
    dome.position.copy(cam.position);
    dome.updateMatrixWorld();
  };
  group.add(dome);

  if (spec.stars && spec.stars.count > 0) {
    const n = spec.stars.count;
    const pos = new Float32Array(n * 3);
    const st = new Float32Array(n * 3);
    let s = 9137;
    const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) {
      const th = rnd() * Math.PI * 2;
      const y = spec.stars.full ? rnd() * 1.9 - 0.9 : 0.02 + Math.pow(rnd(), 0.8) * 0.98;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * r * R * 0.9, y * R * 0.9, Math.sin(th) * r * R * 0.9], i * 3);
      const big = rnd();
      st.set([big > 0.985 ? 2.2 : big > 0.9 ? 1.4 : 0.7 + rnd() * 0.5, rnd(), (spec.stars.brightness ?? 1) * (0.4 + rnd() * 0.8)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aStar', new THREE.BufferAttribute(st, 3));
    const sm = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: { uTime: u.uTime, uFull: { value: spec.stars.full ? 1 : 0 }, uViewH: { value: 800 }, uSize: { value: spec.stars.size ?? 3.2 }, uColor: { value: col(spec.stars.color ?? 0xe8f0ff, 1.4) } },
    });
    const pts = new THREE.Points(g, sm);
    pts.frustumCulled = false;
    pts.renderOrder = -9;
    const vs = new THREE.Vector2();
    pts.onBeforeRender = (r, _s, cam) => {
      pts.position.copy(cam.position);
      pts.updateMatrixWorld();
      r.getDrawingBufferSize(vs);
      sm.uniforms.uViewH.value = vs.y;
    };
    group.add(pts);
  }
  return { group };
}
