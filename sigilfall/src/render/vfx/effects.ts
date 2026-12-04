/**
 * Effect building blocks composed by the battle/menu views into attacks and cinematic
 * ultimates. Everything here is HDR (values > 1 feed the bloom pass), additive and
 * shader-driven: noise-eroded crescent slashes, fresnel energy volumes, shock rings,
 * star flares, camera-facing lightning ribbons, projectile ribbons, weapon swing trails,
 * debris/dust (alpha particles), scorch decals and a tiny pool of point lights for
 * impact illumination (fixed light count → no shader recompiles).
 */
import * as THREE from 'three';
import { Ease, type Clock } from '../../core/tween';
import { glowTexture } from '../materials';
import { Particles } from './particles';
import { flareTexture, noiseTexture, runeCircleTexture, shockTexture } from './textures';
import { PathRibbon, SwingTrail } from './trails';

const v = () => new THREE.Vector3();
const WHITE = 0xffffff;

/** Procedural anime-style magic circle (kept for environment dressing). */
export function magicCircleTexture(): THREE.Texture {
  return runeCircleTexture();
}

export interface OrbHandle {
  mesh: THREE.Object3D;
  remove(): void;
}

// ---------------------------------------------------------------------------- shaders
const SLASH_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const SLASH_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uProg; uniform float uOpacity; uniform float uTime; uniform sampler2D uNoise;
varying vec2 vUv;
void main() {
  float u = vUv.x, w = vUv.y;
  float head = uProg * 1.45;
  float tail = head - 0.95;
  float along = smoothstep(tail, head, u) * (1.0 - smoothstep(head - 0.015, head + 0.05, u));
  float edge = 1.0 - w;
  float n = texture2D(uNoise, vec2(u * 2.6 - uTime * 1.7, w * 0.55 + uProg * 0.4)).r;
  float n2 = texture2D(uNoise, vec2(u * 7.0 + uTime, w * 1.4)).r;
  float streak = smoothstep(0.3, 0.9, n * 0.75 + n2 * 0.45 + edge * 0.35);
  float body = (pow(edge, 0.9) * 0.55 + pow(edge, 4.0) * 0.6) * (0.45 + 0.8 * streak);
  float core = smoothstep(0.86, 1.0, edge) * smoothstep(tail + 0.35, head, u);
  float dissolve = max(0.0, uProg - 0.7) / 0.3;
  float erode = smoothstep(dissolve - 0.05, dissolve + 0.25, n2 + edge * 0.25);
  float a = along * (body + core * 1.6) * uOpacity * erode;
  vec3 col = mix(uColor, vec3(2.4) + uColor * 0.4, clamp(core, 0.0, 1.0));
  gl_FragColor = vec4(col * a, 1.0);
}`;

const ENERGY_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const ENERGY_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uCore; uniform float uOpacity; uniform float uTime;
uniform float uRim; uniform float uCoreMix; uniform vec2 uScroll; uniform float uNoiseAmt; uniform float uFadeV; uniform vec2 uNoiseScale;
uniform sampler2D uNoise;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  float ndv = abs(dot(normalize(vN), normalize(vV)));
  float rim = pow(1.0 - ndv, uRim);
  float center = pow(ndv, 3.0);
  vec2 nuv = vUv * uNoiseScale + uScroll * uTime;
  float n = texture2D(uNoise, nuv).r;
  float n2 = texture2D(uNoise, nuv * 1.7 + vec2(0.37, 0.11)).r;
  float nn = mix(1.0, clamp(n * n2 * 3.2, 0.0, 2.2), uNoiseAmt);
  float fade = mix(1.0, pow(1.0 - vUv.y, 1.25) * smoothstep(0.0, 0.05, vUv.y), uFadeV);
  vec3 col = uColor * (rim * 1.2 + 0.12) + uCore * center * uCoreMix;
  float a = fade * nn * uOpacity;
  gl_FragColor = vec4(col * a, 1.0);
}`;

const SHOCK_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uR; uniform float uW; uniform float uOpacity; uniform float uTime; uniform sampler2D uNoise;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float edge = smoothstep(uR - uW, uR, r) * (1.0 - smoothstep(uR, uR + 0.012, r));
  float wake = smoothstep(uR - uW * 4.0, uR, r) * (1.0 - step(uR, r)) * 0.22;
  float ang = atan(p.y, p.x) / 6.2831853;
  float n = texture2D(uNoise, vec2(ang * 4.0, r * 1.5 - uTime * 0.6)).r;
  float a = (edge * (0.55 + 0.9 * n) + wake * n) * uOpacity;
  vec3 col = mix(uColor, vec3(2.2), edge * edge * 0.55);
  gl_FragColor = vec4(col * a, 1.0);
}`;

const DECAL_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uEmber; uniform float uOpacity; uniform float uHeat; uniform sampler2D uNoise;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float n = texture2D(uNoise, vUv * 1.3).r;
  float mask = 1.0 - smoothstep(0.35 + n * 0.45, 0.9 + n * 0.1, r);
  float cracks = smoothstep(0.62, 0.7, texture2D(uNoise, vUv * 3.1 + 0.2).r) * mask;
  vec3 col = uColor + uEmber * cracks * uHeat * 3.0;
  float a = mask * uOpacity;
  gl_FragColor = vec4(col, a * 0.85);
}`;

// ---------------------------------------------------------------------------- geometry
function crescentGeo(): THREE.BufferGeometry {
  // u: tail (0) → head (1) along the arc; v: outer edge (0) → inner (1)
  const segs = 48, rings = 6, arc = Math.PI * 1.32;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = -arc / 2 + arc * t;
    const thick = 0.05 + 0.42 * Math.pow(Math.sin(Math.pow(t, 0.75) * Math.PI), 0.85);
    for (let j = 0; j <= rings; j++) {
      const u = j / rings;
      const r = 1 - thick * u;
      pos.push(Math.cos(ang) * r, 0, Math.sin(ang) * r);
      uv.push(t, u);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rings; j++) {
    const a = i * (rings + 1) + j, b = a + rings + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function openCyl(radial = 28): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, radial, 8, true);
  g.translate(0, 0.5, 0);
  return g;
}

function groundPlane(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

function hdr(color: number, k: number): THREE.Color {
  return new THREE.Color(color).multiplyScalar(k);
}

type ProjectileKind = 'orb' | 'arrow' | 'paper' | 'shard';

export interface ImpactOpts {
  power?: number;
  crit?: boolean;
  color2?: number;
  /** emit dust / debris from the ground below */
  ground?: boolean;
  dir?: THREE.Vector3;
}

export class Fx {
  readonly particles = new Particles();
  readonly group = new THREE.Group();
  /** time used by the shaders (scaled by the battle clock) */
  time = 0;
  private cam: THREE.Camera | null;
  private geo = {
    crescent: crescentGeo(),
    cyl: openCyl(),
    cylThin: openCyl(14),
    ground: groundPlane(),
    sphere: new THREE.SphereGeometry(1, 32, 20),
    plane: new THREE.PlaneGeometry(1, 1),
    beamCyl: (() => { const g = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true); g.rotateX(Math.PI / 2); return g; })(),
  };
  private live = new Set<THREE.Object3D>();
  private shaders = new Set<THREE.ShaderMaterial>();
  private swings = new Set<SwingTrail>();
  private lights: THREE.PointLight[] = [];
  private lightLife: { t: number; dur: number; peak: number }[] = [];

  constructor(scene: THREE.Scene, private clock: Clock, camera?: THREE.Camera) {
    this.cam = camera ?? null;
    this.group.add(this.particles.points);
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(WHITE, 0, 9, 1.6);
      l.castShadow = false;
      this.lights.push(l);
      this.lightLife.push({ t: 1, dur: 1, peak: 0 });
      this.group.add(l);
    }
    scene.add(this.group);
  }

  setCamera(c: THREE.Camera): void {
    this.cam = c;
  }

  private camPos(): THREE.Vector3 {
    return this.cam ? this.cam.position : new THREE.Vector3(0, 5, 12);
  }

  update(dt: number): void {
    this.time += dt;
    this.particles.update(dt);
    for (const s of this.shaders) if (s.uniforms.uTime) s.uniforms.uTime.value = this.time;
    for (const s of this.swings) {
      s.update(dt, this.time);
      if (!s.alive) { this.swings.delete(s); s.dispose(); }
    }
    for (let i = 0; i < this.lights.length; i++) {
      const L = this.lightLife[i];
      if (L.t >= L.dur) { this.lights[i].intensity = 0; continue; }
      L.t += dt;
      const k = Math.min(1, L.t / L.dur);
      this.lights[i].intensity = L.peak * (k < 0.08 ? k / 0.08 : Math.pow(1 - (k - 0.08) / 0.92, 2));
    }
  }

  clear(): void {
    for (const o of [...this.live]) this.disposeObj(o);
    this.live.clear();
    for (const s of this.swings) s.dispose();
    this.swings.clear();
    this.particles.clear();
    for (const l of this.lights) l.intensity = 0;
    for (const L of this.lightLife) L.t = L.dur;
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
  }

  // ------------------------------------------------------------------ material helpers
  private basic(color: number | THREE.Color, map?: THREE.Texture, blending: THREE.Blending = THREE.AdditiveBlending): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending, side: THREE.DoubleSide, map: map ?? null, toneMapped: false, fog: false });
  }

  private sprite(map: THREE.Texture, color: THREE.Color | number, opacity = 1): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, opacity, fog: false }));
    return s;
  }

  private shader(frag: string, uniforms: Record<string, THREE.IUniform>, vert = SLASH_VERT, blending: THREE.Blending = THREE.AdditiveBlending): THREE.ShaderMaterial {
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: this.time }, uNoise: { value: noiseTexture() }, uOpacity: { value: 1 }, ...uniforms },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending,
      side: THREE.DoubleSide,
    });
    this.shaders.add(m);
    return m;
  }

  private energy(color: number, o: { core?: number; rim?: number; coreMix?: number; scroll?: [number, number]; noise?: number; fadeV?: number; noiseScale?: [number, number]; k?: number } = {}): THREE.ShaderMaterial {
    const k = o.k ?? 2;
    return this.shader(ENERGY_FRAG, {
      uColor: { value: hdr(color, k) },
      uCore: { value: hdr(o.core ?? WHITE, k * 1.1) },
      uRim: { value: o.rim ?? 1.6 },
      uCoreMix: { value: o.coreMix ?? 0 },
      uScroll: { value: new THREE.Vector2(...(o.scroll ?? [0, -1.2])) },
      uNoiseAmt: { value: o.noise ?? 0.8 },
      uFadeV: { value: o.fadeV ?? 0 },
      uNoiseScale: { value: new THREE.Vector2(...(o.noiseScale ?? [2, 1.5])) },
    }, ENERGY_VERT);
  }

  private addObj<T extends THREE.Object3D>(o: T, order = 8): T {
    o.renderOrder = order;
    o.frustumCulled = false;
    this.group.add(o);
    this.live.add(o);
    return o;
  }

  private disposeObj(o: THREE.Object3D): void {
    o.removeFromParent();
    o.traverse((x) => {
      const m = (x as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const list = Array.isArray(m) ? m : m ? [m] : [];
      for (const mm of list) {
        if (mm instanceof THREE.ShaderMaterial) this.shaders.delete(mm);
        mm.dispose();
      }
      const g = (x as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (g && (x as THREE.Object3D).userData.ownGeo) g.dispose();
    });
    this.live.delete(o);
  }

  // ------------------------------------------------------------------ lights
  /** Brief point-light flash (pooled; impacts light up the miniatures and ground). */
  light(pos: THREE.Vector3, color: number, intensity = 18, dur = 0.35): void {
    let best = 0, bestV = Infinity;
    for (let i = 0; i < this.lights.length; i++) {
      const L = this.lightLife[i];
      const remain = L.t >= L.dur ? -1 : this.lights[i].intensity;
      if (remain < bestV) { bestV = remain; best = i; }
    }
    const l = this.lights[best];
    l.position.copy(pos);
    l.color.setHex(color);
    this.lightLife[best] = { t: 0, dur: Math.max(0.05, dur), peak: intensity };
  }

  // ------------------------------------------------------------------ primitives
  /** Crescent sword arc cutting through `pos`: noise-eroded body, white-hot leading edge, spark spray. */
  slash(pos: THREE.Vector3, yaw: number, color: number, scale = 1.2, tilt = 0.5, dur = 0.3): void {
    const mat = this.shader(SLASH_FRAG, { uColor: { value: hdr(color, 3) }, uProg: { value: 0 } });
    const grp = this.addObj(new THREE.Group(), 10);
    grp.position.copy(pos);
    grp.rotation.set(tilt, yaw, 0, 'YXZ');
    grp.scale.setScalar(scale);
    const m = new THREE.Mesh(this.geo.crescent, mat);
    m.renderOrder = 10;
    m.frustumCulled = false;
    // offset the pivot so the middle of the arc passes through the target
    m.position.x = -0.78;
    grp.add(m);
    const d = Math.max(0.24, dur * 1.3);
    void this.clock.tween(d, (_e, raw) => {
      mat.uniforms.uProg.value = Ease.outQuad(raw);
      m.rotation.y = -0.6 + Ease.outCubic(raw) * 0.85;
      grp.scale.setScalar(scale * (0.9 + 0.18 * Ease.outCubic(raw)));
      mat.uniforms.uOpacity.value = raw < 0.7 ? 1 : 1 - (raw - 0.7) / 0.3;
    }).then(() => this.disposeObj(grp));
    // sparks fly off tangentially along the arc
    const tangent = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    this.particles.emit(14, { pos, spread: 0.35 * scale, vel: tangent.multiplyScalar(3), speed: 3.5, up: 0.3, color, color2: WHITE, life: [0.15, 0.4], size: [0.025, 0.05], shape: 'streak', stretch: 0.045, drag: 2.5, gravity: 4, intensity: 2.2 });
    this.particles.emit(6, { pos, spread: 0.45 * scale, speed: 0.8, color, life: [0.2, 0.4], size: [0.12, 0.25], sizeEnd: 0.2, shape: 'glow', intensity: 1.2 });
  }

  /** Ground shockwave ring with a bright leading edge. */
  ring(pos: THREE.Vector3, color: number, r0: number, r1: number, dur = 0.5, y = 0.05): void {
    const mat = this.shader(SHOCK_FRAG, { uColor: { value: hdr(color, 2) }, uR: { value: 0 }, uW: { value: 0.07 } });
    const m = this.addObj(new THREE.Mesh(this.geo.ground, mat), 9);
    m.position.set(pos.x, y, pos.z);
    m.scale.setScalar(r1 * 2.04);
    const start = Math.max(0.02, r0 / r1);
    void this.clock.tween(dur, (e, raw) => {
      mat.uniforms.uR.value = start + (0.98 - start) * e;
      mat.uniforms.uW.value = 0.12 * (1 - raw) + 0.02;
      mat.uniforms.uOpacity.value = 1 - raw * raw;
    }, Ease.outCubic).then(() => this.disposeObj(m));
  }

  /** Camera-facing shock ring (air burst at an impact point). */
  shock(pos: THREE.Vector3, color: number, size = 1.6, dur = 0.3): void {
    const s = this.addObj(this.sprite(shockTexture(), hdr(color, 2.2)), 12);
    s.position.copy(pos);
    s.material.rotation = Math.random() * Math.PI;
    void this.clock.tween(dur, (e, raw) => {
      s.scale.setScalar(size * (0.25 + 0.95 * e));
      s.material.opacity = 1 - raw;
    }, Ease.outCubic).then(() => this.disposeObj(s));
  }

  /** Rotating magic circle (two counter-rotating rune layers + light curtain); returns a remover. */
  circle(pos: THREE.Vector3, color: number, radius: number, dur = 1.2, hold = false): OrbHandle {
    const grp = this.addObj(new THREE.Group(), 7);
    grp.position.set(pos.x, pos.y + 0.05, pos.z);
    const outerMat = this.basic(hdr(color, 1.9), runeCircleTexture());
    const outer = new THREE.Mesh(this.geo.ground, outerMat);
    outer.renderOrder = 7;
    const innerMat = this.basic(hdr(color, 1.4).lerp(hdr(WHITE, 1.6), 0.35), runeCircleTexture());
    const inner = new THREE.Mesh(this.geo.ground, innerMat);
    inner.scale.setScalar(0.62);
    inner.position.y = 0.012;
    inner.renderOrder = 7;
    const glowMat = this.basic(hdr(color, 0.55), glowTexture());
    const glow = new THREE.Mesh(this.geo.ground, glowMat);
    glow.scale.setScalar(1.5);
    glow.position.y = -0.01;
    const curtainMat = this.energy(color, { rim: 1.4, fadeV: 1, noise: 0.9, scroll: [0.05, -0.6], noiseScale: [4, 1], k: 1.1 });
    const curtain = new THREE.Mesh(this.geo.cyl, curtainMat);
    curtain.scale.set(0.48, 0, 0.48);
    grp.add(glow, outer, inner, curtain);
    let alive = true, fade = 1;
    const off = this.clock.onFrame((dt) => {
      outer.rotation.y += dt * 0.55;
      inner.rotation.y -= dt * 1.1;
    });
    const setOpacity = (k: number) => {
      outerMat.opacity = k;
      innerMat.opacity = k * 0.9;
      glowMat.opacity = k * 0.8;
      curtainMat.uniforms.uOpacity.value = k * 0.22;
    };
    const remove = () => {
      if (!alive) return;
      alive = false;
      void this.clock.tween(0.3, (e) => { setOpacity(fade * (1 - e)); curtain.scale.y = radius * 0.6 * (1 - e); }).then(() => { off(); this.disposeObj(grp); });
    };
    void this.clock.tween(0.4, (e) => {
      grp.scale.setScalar(radius * 2 * (0.25 + 0.75 * e));
      fade = Math.min(1, e * 1.4);
      setOpacity(fade);
      curtain.scale.y = 0.42 * e;
    }, Ease.outBack);
    this.particles.emit(Math.round(10 + radius * 6), { pos: grp.position, spread: radius * 0.9, spreadY: 0.02, vel: new THREE.Vector3(0, 1.4, 0), speed: 0.3, color, color2: WHITE, life: [0.5, 1], size: [0.03, 0.06], shape: 'spark', drag: 0.4, intensity: 2 });
    if (!hold) void this.clock.wait(dur).then(remove);
    return { mesh: grp, remove };
  }

  /** Volumetric light pillar (outer fresnel shell + white core + ground ring). */
  pillar(pos: THREE.Vector3, color: number, radius = 0.6, height = 8, dur = 0.9): void {
    const grp = this.addObj(new THREE.Group(), 9);
    grp.position.set(pos.x, 0, pos.z);
    const outerMat = this.energy(color, { rim: 1.4, fadeV: 1, noise: 0.85, scroll: [0.1, -2.2], noiseScale: [3, 1.2], k: 2.2 });
    const outer = new THREE.Mesh(this.geo.cyl, outerMat);
    const coreMat = this.energy(WHITE, { rim: 0.6, coreMix: 1.4, core: color, fadeV: 1, noise: 0.5, scroll: [0, -3], k: 1.6 });
    const core = new THREE.Mesh(this.geo.cylThin, coreMat);
    grp.add(outer, core);
    void this.clock.tween(dur, (_e, raw) => {
      const grow = Ease.outCubic(Math.min(1, raw * 4.5));
      const thin = raw < 0.55 ? 1 : 1 - (raw - 0.55) / 0.45;
      outer.scale.set(radius * (0.35 + 0.65 * grow) * (0.4 + 0.6 * thin), height * grow, radius * (0.35 + 0.65 * grow) * (0.4 + 0.6 * thin));
      core.scale.set(radius * 0.38 * thin, height * grow * 0.95, radius * 0.38 * thin);
      outer.rotation.y += 0.04;
      outerMat.uniforms.uOpacity.value = thin;
      coreMat.uniforms.uOpacity.value = thin;
    }).then(() => this.disposeObj(grp));
    this.ring(pos, color, radius * 0.4, radius * 3, dur * 0.7);
    this.light(new THREE.Vector3(pos.x, 1.2, pos.z), color, 26, dur * 0.8);
    this.particles.emit(18, { pos: new THREE.Vector3(pos.x, 0.2, pos.z), spread: radius * 0.8, spreadY: 0.05, vel: new THREE.Vector3(0, 7, 0), speed: 1.2, color, color2: WHITE, life: [0.35, 0.8], size: [0.03, 0.06], shape: 'streak', stretch: 0.03, drag: 0.6, intensity: 2.2 });
  }

  /** Radial burst of glows + streak sparks. */
  burst(pos: THREE.Vector3, color: number, n = 24, speed = 4, size = 0.25, color2?: number): void {
    const glows = Math.max(4, Math.round(n * 0.45));
    this.particles.emit(glows, { pos, spread: 0.15, radial: speed * 0.8, speed: speed * 0.3, color, color2, life: [0.3, 0.65], size: [size * 0.7, size * 1.3], sizeEnd: 0.15, drag: 3.5, shape: 'glow', intensity: 1.6 });
    this.particles.emit(n - glows, { pos, spread: 0.1, radial: speed * 1.6, speed: speed * 0.4, color, color2: color2 ?? WHITE, life: [0.2, 0.5], size: [size * 0.12, size * 0.22], drag: 3, gravity: 2, shape: 'streak', stretch: 0.035, intensity: 2.4 });
  }

  /** Hot metal sparks with gravity. */
  sparks(pos: THREE.Vector3, color: number, n = 14): void {
    this.particles.emit(n, { pos, spread: 0.1, speed: 7, up: 0.7, color, color2: WHITE, life: [0.2, 0.5], size: [0.02, 0.04], gravity: 11, drag: 1, shape: 'streak', stretch: 0.04, intensity: 2.6 });
    this.particles.emit(Math.ceil(n / 3), { pos, spread: 0.15, speed: 2, color, life: [0.12, 0.25], size: [0.12, 0.22], sizeEnd: 0.3, shape: 'glow', intensity: 1.8 });
  }

  /** Star flare: spiked glint + soft bloom halo. */
  flare(pos: THREE.Vector3, color: number, size = 1.5, dur = 0.35): void {
    const halo = this.addObj(this.sprite(glowTexture(), hdr(color, 1.6)), 12);
    const star = this.addObj(this.sprite(flareTexture(), hdr(color, 1.3).lerp(hdr(WHITE, 2.4), 0.5)), 13);
    halo.position.copy(pos);
    star.position.copy(pos);
    const rot = Math.random() * Math.PI;
    void this.clock.tween(dur, (e, raw) => {
      halo.scale.setScalar(size * (0.5 + 0.7 * e));
      halo.material.opacity = 1 - raw;
      const pop = raw < 0.18 ? raw / 0.18 : 1 - (raw - 0.18) / 0.82;
      star.scale.setScalar(size * 1.25 * (0.35 + 0.9 * pop));
      star.material.opacity = Math.max(0, pop);
      star.material.rotation = rot + raw * 0.6;
    }, Ease.outCubic).then(() => { this.disposeObj(halo); this.disposeObj(star); });
  }

  /** Glowing sphere (moons, singularities, shields). Caller animates / removes. */
  orb(pos: THREE.Vector3, color: number, radius: number, opts: { core?: number; opacity?: number } = {}): OrbHandle {
    const grp = this.addObj(new THREE.Group(), 9);
    grp.position.copy(pos);
    const shellMat = this.energy(color, { rim: 1.8, coreMix: opts.core !== undefined ? 0.25 : 0.05, noise: 0.7, scroll: [0.15, 0.25], noiseScale: [3, 2], k: 2 * (opts.opacity ?? 0.55) / 0.55 });
    const shell = new THREE.Mesh(this.geo.sphere, shellMat);
    shell.scale.setScalar(radius);
    grp.add(shell);
    if (opts.core !== undefined) {
      const coreMat = this.energy(color, { rim: 0.8, coreMix: 1.2, core: opts.core, noise: 0.6, scroll: [0.3, 0.1], k: 1.3 });
      const core = new THREE.Mesh(this.geo.sphere, coreMat);
      core.scale.setScalar(radius * 0.62);
      grp.add(core);
    }
    const spr = this.sprite(glowTexture(), hdr(color, 0.7), 0.7);
    spr.scale.setScalar(radius * 3.2);
    grp.add(spr);
    return { mesh: grp, remove: () => this.disposeObj(grp) };
  }

  /** Expanding barrier dome with a fresnel rim and drifting energy. */
  dome(pos: THREE.Vector3, color: number, radius: number, dur = 1.0): void {
    const mat = this.energy(color, { rim: 2.2, noise: 0.9, scroll: [0.08, 0.4], noiseScale: [6, 3], k: 2 });
    const m = this.addObj(new THREE.Mesh(this.geo.sphere, mat), 9);
    m.position.set(pos.x, 0, pos.z);
    void this.clock.tween(dur, (_e, raw) => {
      const g = Ease.outBack(Math.min(1, raw * 3.5));
      m.scale.set(radius * g, radius * 0.85 * g, radius * g);
      mat.uniforms.uOpacity.value = raw < 0.7 ? 1 : 1 - (raw - 0.7) / 0.3;
    }).then(() => this.disposeObj(m));
    this.ring(pos, color, radius * 0.3, radius * 1.3, dur * 0.5);
  }

  /** Energy beam: white core, coloured rim, scrolling noise, flares at both ends. */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: number, width = 0.25, dur = 0.4): void {
    const mat = this.energy(color, { rim: 1.1, coreMix: 0.85, noise: 0.85, scroll: [0, -5], noiseScale: [2, 6], k: 1.9 });
    const m = this.addObj(new THREE.Mesh(this.geo.beamCyl, mat), 10);
    const len = from.distanceTo(to);
    m.position.addVectors(from, to).multiplyScalar(0.5);
    m.lookAt(to);
    void this.clock.tween(dur, (_e, raw) => {
      const w = width * (raw < 0.15 ? Ease.outCubic(raw / 0.15) * 1.25 : 1.25 - 0.25 * Math.min(1, (raw - 0.15) / 0.2)) * (raw > 0.7 ? 1 - (raw - 0.7) / 0.3 : 1) * (0.9 + 0.2 * Math.random());
      m.scale.set(w, w, len);
    }).then(() => this.disposeObj(m));
    this.flare(to, color, 1.4 + width * 2, dur);
    this.flare(from, color, 0.8 + width, dur * 0.8);
    this.light(to, color, 14, dur);
  }

  /** Branching lightning ribbons that re-jag every couple of frames. */
  lightning(from: THREE.Vector3, to: THREE.Vector3, color: number, dur = 0.35): void {
    const segs = 14;
    const bolts = [new PathRibbon(segs + 1, color, 3.4), new PathRibbon(segs + 1, color, 0.7), new PathRibbon(8, color, 2.2), new PathRibbon(segs + 1, color, 1.8)];
    for (const b of bolts) { b.mat.uniforms.uHead.value = 0; this.addObj(b.mesh, 11); b.mesh.userData.ownGeo = true; }
    const len = from.distanceTo(to);
    const side = new THREE.Vector3().subVectors(to, from).cross(new THREE.Vector3(0, 1, 0)).normalize();
    const jag = (n: number, a: THREE.Vector3, b: THREE.Vector3, amp: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const j = i === 0 || i === n ? 0 : amp * Math.sin(t * Math.PI);
        pts.push(new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3((Math.random() - 0.5) * j, (Math.random() - 0.5) * j, (Math.random() - 0.5) * j)).addScaledVector(side, (Math.random() - 0.5) * j));
      }
      return pts;
    };
    const rebuild = () => {
      const cp = this.camPos();
      const main = jag(segs, from, to, Math.min(0.9, len * 0.12));
      bolts[0].set(main, (u) => 0.09 * (0.6 + 0.4 * Math.sin(u * Math.PI)), cp);
      bolts[1].set(main, 0.34, cp);
      bolts[3].set(jag(segs, from, to, Math.min(1.2, len * 0.16)), 0.04, cp);
      const k = 3 + Math.floor(Math.random() * (segs - 6));
      const bEnd = main[k].clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, -0.3 - Math.random() * 0.6, (Math.random() - 0.5) * 1.2));
      bolts[2].set(jag(7, main[k], bEnd, 0.3), (u) => 0.05 * (1 - u * 0.8), cp);
    };
    rebuild();
    let frame = 0;
    void this.clock.tween(dur, (_e, raw) => {
      if (++frame % 2 === 0) rebuild();
      const flick = raw > 0.5 ? (1 - raw) * 2 * (Math.random() > 0.25 ? 1 : 0.3) : 1;
      for (const b of bolts) b.mat.uniforms.uOpacity.value = flick;
    }).then(() => { for (const b of bolts) this.disposeObj(b.mesh); });
    this.flare(to, color, 1.6, dur);
    this.light(to, color, 22, dur);
    this.sparks(to, color, 10);
  }

  /** Fire a projectile with a ribbon trail; resolves on arrival. */
  projectile(from: THREE.Vector3, to: THREE.Vector3, color: number, o: { dur?: number; arc?: number; size?: number; kind?: ProjectileKind; trail?: number } = {}): Promise<void> {
    const dur = o.dur ?? 0.35;
    const size = o.size ?? 0.35;
    const grp = this.addObj(new THREE.Group(), 10);
    const kind = o.kind ?? 'orb';
    let spinner: THREE.Object3D | null = null;
    if (kind === 'arrow') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x7a5634, roughness: 0.7 });
      const steel = new THREE.MeshStandardMaterial({ color: 0xe8eef6, metalness: 0.9, roughness: 0.25, emissive: color, emissiveIntensity: 0.6 });
      const fletch = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, side: THREE.DoubleSide });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.72, 6), wood);
      shaft.rotation.x = Math.PI / 2;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.17, 4), steel);
      head.rotation.x = Math.PI / 2;
      head.position.z = 0.43;
      grp.add(shaft, head);
      for (let i = 0; i < 3; i++) {
        const f = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.06), fletch);
        f.position.z = -0.3;
        f.rotation.set(0, Math.PI / 2, (i / 3) * Math.PI * 2);
        f.position.x = Math.cos((i / 3) * Math.PI * 2) * 0.03;
        f.position.y = Math.sin((i / 3) * Math.PI * 2) * 0.03;
        grp.add(f);
      }
      const glow = this.sprite(glowTexture(), hdr(color, 1.4), 0.9);
      glow.scale.setScalar(0.55);
      glow.position.z = 0.4;
      grp.add(glow);
      grp.traverse((x) => { if ((x as THREE.Mesh).isMesh) x.userData.ownGeo = true; });
    } else if (kind === 'paper') {
      const spin = new THREE.Group();
      const paper = new THREE.MeshStandardMaterial({ color: 0xf6ecd0, roughness: 0.85, side: THREE.DoubleSide, emissive: 0x403020, emissiveIntensity: 0.3 });
      const ink = new THREE.MeshBasicMaterial({ color: hdr(0xff3040, 1.4), side: THREE.DoubleSide, toneMapped: false });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.4), paper);
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.28), ink);
      mark.position.z = 0.003;
      const mark2 = mark.clone();
      mark2.position.z = -0.003;
      spin.add(p, mark, mark2);
      spin.traverse((x) => { x.userData.ownGeo = true; });
      const glow = this.sprite(glowTexture(), hdr(color, 1.2), 0.8);
      glow.scale.setScalar(0.7);
      grp.add(spin, glow);
      spinner = spin;
    } else if (kind === 'shard') {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.5, 0), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.92 }));
      crystal.scale.set(0.55, 0.55, 1.9);
      crystal.userData.ownGeo = true;
      const glow = this.sprite(glowTexture(), hdr(color, 1.3), 0.9);
      glow.scale.setScalar(size * 2.4);
      grp.add(crystal, glow);
    } else {
      const halo = this.sprite(glowTexture(), hdr(color, 1.8));
      halo.scale.setScalar(size * 2.6);
      const core = this.sprite(glowTexture(), hdr(WHITE, 2.4));
      core.scale.setScalar(size * 0.9);
      const star = this.sprite(flareTexture(), hdr(color, 1.4).lerp(hdr(WHITE, 2), 0.4), 0.8);
      star.scale.setScalar(size * 2.2);
      grp.add(halo, star, core);
      spinner = star;
    }
    grp.position.copy(from);
    const ribbon = new PathRibbon(14, color, kind === 'arrow' ? 1.4 : 2.2);
    ribbon.mesh.userData.ownGeo = true;
    this.addObj(ribbon.mesh, 9);
    const hist: THREE.Vector3[] = [from.clone()];
    const prev = from.clone();
    const arc = o.arc ?? 0;
    const width = kind === 'arrow' ? 0.035 : kind === 'paper' ? 0.06 : size * 0.38;
    return this.clock.tween(dur, (_e, raw) => {
      const p = v().lerpVectors(from, to, raw);
      p.y += Math.sin(raw * Math.PI) * arc;
      grp.position.copy(p);
      const dir = v().subVectors(p, prev);
      if ((kind === 'arrow' || kind === 'shard') && dir.lengthSq() > 1e-8) grp.lookAt(v().copy(p).add(dir));
      if (spinner) {
        if (kind === 'paper') { spinner.rotation.z += 0.35; spinner.rotation.y += 0.22; }
        else (spinner as THREE.Sprite).material.rotation += 0.15;
      }
      hist.push(p.clone());
      if (hist.length > 12) hist.shift();
      ribbon.set(hist, (u) => width * u, this.camPos());
      this.particles.emit(o.trail ?? 2, { pos: p, spread: 0.06, color, color2: WHITE, life: [0.15, 0.35], size: [size * 0.2, size * 0.45], sizeEnd: 0.1, shape: kind === 'paper' ? 'spark' : 'glow', intensity: 1.6 });
      prev.copy(p);
    }).then(() => {
      this.disposeObj(grp);
      // let the tail fade out briefly after arrival
      void this.clock.tween(0.12, (e) => { ribbon.mat.uniforms.uOpacity.value = 1 - e; }).then(() => this.disposeObj(ribbon.mesh));
    });
  }

  /** Big falling object (meteor / moon / spear of light) with a fire tail and heavy impact. */
  async meteor(from: THREE.Vector3, to: THREE.Vector3, color: number, size = 0.8, dur = 0.5): Promise<void> {
    const o = this.orb(from, color, size, { core: WHITE, opacity: 0.6 });
    const ribbon = new PathRibbon(16, color, 2.4);
    ribbon.mesh.userData.ownGeo = true;
    this.addObj(ribbon.mesh, 9);
    const hist: THREE.Vector3[] = [];
    await this.clock.tween(dur, (e) => {
      o.mesh.position.lerpVectors(from, to, e);
      o.mesh.rotation.y += 0.1;
      hist.push(o.mesh.position.clone());
      if (hist.length > 14) hist.shift();
      ribbon.set(hist, (u) => size * 0.85 * u, this.camPos());
      this.particles.emit(3, { pos: o.mesh.position, spread: size * 0.5, color, color2: WHITE, life: [0.2, 0.45], size: [size * 0.4, size * 0.8], sizeEnd: 0.15, shape: 'glow', intensity: 1.8 });
      this.particles.emit(1, { pos: o.mesh.position, spread: size * 0.4, speed: 0.4, color: 0x2a2030, life: [0.5, 0.9], size: [size * 0.5, size * 0.9], sizeEnd: 2, shape: 'smoke', blend: 'alpha', alpha: 0.45 });
    }, Ease.inQuad);
    o.remove();
    this.disposeObj(ribbon.mesh);
    this.impact(to, color, { power: 2.2, ground: true });
    this.ring(to, color, 0.5, 4.2, 0.65);
    this.scorch(to, size * 2.2, color);
  }

  /** Rising aura particles around a point (ultimate charge). */
  aura(pos: THREE.Vector3, color: number, radius = 0.8, n = 6): void {
    this.particles.emit(n, { pos, spread: radius, spreadY: 0.15, vel: new THREE.Vector3(0, 2.6, 0), color, color2: WHITE, life: [0.4, 0.9], size: [0.025, 0.05], shape: 'streak', stretch: 0.05, drag: 0.4, intensity: 2.2 });
    this.particles.emit(Math.ceil(n / 2), { pos, spread: radius * 0.8, spreadY: 0.2, vel: new THREE.Vector3(0, 1.4, 0), color, life: [0.5, 1], size: [0.16, 0.32], sizeEnd: 0.1, shape: 'glow', intensity: 1.1 });
  }

  // ------------------------------------------------------------------ composites (new)
  /** Full hit reaction: star flare, air shock, spark spray, light pop, optional ground dust. */
  impact(pos: THREE.Vector3, color: number, o: ImpactOpts = {}): void {
    const p = o.power ?? 1;
    const crit = !!o.crit;
    this.flare(pos, crit ? WHITE : color, (1.1 + p * 0.5) * (crit ? 1.5 : 1), 0.28 + p * 0.05);
    this.shock(pos, o.color2 ?? color, 1.2 + p * 0.7, 0.26);
    const dir = o.dir?.clone().normalize();
    this.particles.emit(Math.round(10 + p * 10), {
      pos, spread: 0.08, vel: dir ? dir.multiplyScalar(4) : undefined, radial: 6 + p * 3, speed: 2, up: 0.2,
      color, color2: o.color2 ?? WHITE, life: [0.15, 0.4], size: [0.025, 0.05], shape: 'streak', stretch: 0.04, drag: 3, gravity: 6, intensity: 2.6,
    });
    if (crit) this.particles.emit(6, { pos, spread: 0.05, radial: 9, color: WHITE, color2: color, life: [0.12, 0.25], size: [0.05, 0.08], shape: 'streak', stretch: 0.07, drag: 4, intensity: 3 });
    this.light(pos, color, 10 + p * 8, 0.22 + p * 0.06);
    if (o.ground) this.dust(new THREE.Vector3(pos.x, 0.05, pos.z), 0.6 + p * 0.4);
  }

  /** Low rolling dust cloud (alpha particles). */
  dust(pos: THREE.Vector3, size = 1, color = 0x9a8a78): void {
    this.particles.emit(Math.round(6 + size * 6), { pos, spread: 0.3 * size, spreadY: 0.05, radial: 1.8 * size, speed: 0.3, up: 0.6, color, color2: 0x6a5e52, life: [0.6, 1.1], size: [0.35 * size, 0.6 * size], sizeEnd: 2.2, drag: 2.5, shape: 'smoke', blend: 'alpha', alpha: 0.5, spin: 0.6 });
  }

  /** Chunks of rock / ice / crystal thrown up by heavy impacts. */
  debris(pos: THREE.Vector3, color = 0x5a4c40, n = 12, speed = 5): void {
    this.particles.emit(n, { pos, spread: 0.25, spreadY: 0.1, radial: speed * 0.6, vel: new THREE.Vector3(0, speed, 0), speed: speed * 0.35, color, color2: 0x2a221c, life: [0.6, 1], size: [0.08, 0.16], sizeEnd: 0.9, gravity: 16, drag: 0.4, shape: 'shard', blend: 'alpha', alpha: 1, spin: 8 });
  }

  /** Scorched / frosted ground decal with glowing embers that cool off. */
  scorch(pos: THREE.Vector3, radius = 1.2, ember = 0xff6a20, dur = 2.6): void {
    const mat = this.shader(DECAL_FRAG, { uColor: { value: new THREE.Color(0x120c0a) }, uEmber: { value: new THREE.Color(ember) }, uHeat: { value: 1 } }, SLASH_VERT, THREE.NormalBlending);
    const m = this.addObj(new THREE.Mesh(this.geo.ground, mat), 6);
    m.position.set(pos.x, 0.025, pos.z);
    m.rotation.y = Math.random() * Math.PI * 2;
    m.scale.setScalar(radius * 2);
    void this.clock.tween(dur, (_e, raw) => {
      mat.uniforms.uHeat.value = Math.max(0, 1 - raw * 2.2);
      mat.uniforms.uOpacity.value = raw < 0.6 ? 0.8 : 0.8 * (1 - (raw - 0.6) / 0.4);
    }).then(() => this.disposeObj(m));
  }

  /** Weapon swing trail sampled from live points for `dur` seconds. */
  swing(base: () => THREE.Vector3, tip: () => THREE.Vector3, color: number, dur = 0.3, life = 0.14): void {
    const s = new SwingTrail(color, life, 24, 2.2);
    this.group.add(s.mesh);
    this.swings.add(s);
    const off = this.clock.onFrame(() => s.push(base(), tip()));
    s.push(base(), tip());
    void this.clock.wait(dur).then(() => { off(); s.sampling = false; });
  }

  /** Converging motes sucked into a point (charge-up). */
  converge(pos: THREE.Vector3, color: number, radius = 2, n = 16, dur = 0.5): void {
    for (let i = 0; i < n; i++) {
      const dir = new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.3) * 0.8, Math.random() - 0.5).normalize();
      const start = pos.clone().addScaledVector(dir, radius * (0.7 + Math.random() * 0.5));
      const vel = dir.multiplyScalar(-radius / dur);
      this.particles.emit(1, { pos: start, vel, color, color2: WHITE, life: [dur * 0.9, dur], size: [0.025, 0.045], shape: 'streak', stretch: 0.05, drag: 0, intensity: 2.4 });
    }
  }

  /** Large ultimate detonation: white-out flare, double shock, pillar of embers, dust & debris. */
  nova(pos: THREE.Vector3, color: number, radius = 3, color2 = WHITE): void {
    this.flare(pos, color2, radius * 1.8, 0.5);
    this.shock(pos, color, radius * 1.6, 0.4);
    this.ring(pos, color, 0.3, radius * 1.4, 0.7);
    this.ring(pos, color2, 0.2, radius, 0.45);
    this.burst(pos, color, 60, 8, 0.5, color2);
    this.light(pos.clone().setY(Math.max(1, pos.y)), color, 40, 0.6);
    const g = new THREE.Vector3(pos.x, 0.05, pos.z);
    this.dust(g, radius * 0.7);
    this.debris(g, 0x4a4038, 14, 6);
  }
}
