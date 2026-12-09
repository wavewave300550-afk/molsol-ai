// Visual effects: GPU point-sprite particles (additive + alpha pools), shockwave rings,
// beams / lightning, meteors, breath cones, projectile visuals, ground zones and flash lights.
import * as THREE from 'three';
import type { Projectile, Sim, Zone } from '../combat/sim';
import type { Engine } from './engine';
import { discTexture, glowTexture, ringTexture, runeCircleTexture } from './textures';

type ColorIn = THREE.ColorRepresentation;
const tmpC = new THREE.Color();
const rand = (a: number, b: number) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ particles

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, aSize * uScale);
}`;

const FRAG_ADD = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float core = exp(-r * r * 5.0);
  float a = vAlpha * (core * 0.85 + (1.0 - r) * 0.15);
  gl_FragColor = vec4(vColor * a * 1.6 + vec3(core * core * a * 0.6), 1.0);
}`;

const FRAG_NORM = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = vAlpha * smoothstep(1.0, 0.25, r);
  gl_FragColor = vec4(vColor, a);
}`;

interface Emit {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  color: ColorIn;
  size: number;
  life: number;
  grow?: number;      // size multiplier at end of life
  gravity?: number;   // units/s^2 downward (negative = rises)
  drag?: number;      // 0..1 per second
  alpha?: number;
  fadeIn?: number;    // fraction of life
}

class ParticlePool {
  readonly max: number;
  points: THREE.Points;
  private geo: THREE.BufferGeometry;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private size0: Float32Array;
  private grow: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private a0: Float32Array;
  private fadeIn: Float32Array;
  private cursor = 0;
  private active = 0;
  mat: THREE.ShaderMaterial;

  constructor(max: number, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.fadeIn = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 40 } },
      vertexShader: VERT,
      fragmentShader: additive ? FRAG_ADD : FRAG_NORM,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 15;
  }

  emit(e: Emit): void {
    // find a dead slot (ring buffer; overwrite the oldest when full)
    let i = this.cursor;
    for (let k = 0; k < this.max; k++) {
      const j = (this.cursor + k) % this.max;
      if (this.life[j] <= 0) { i = j; break; }
    }
    this.cursor = (i + 1) % this.max;
    this.pos[i * 3] = e.x; this.pos[i * 3 + 1] = e.y; this.pos[i * 3 + 2] = e.z;
    this.vel[i * 3] = e.vx ?? 0; this.vel[i * 3 + 1] = e.vy ?? 0; this.vel[i * 3 + 2] = e.vz ?? 0;
    tmpC.set(e.color);
    this.col[i * 3] = tmpC.r; this.col[i * 3 + 1] = tmpC.g; this.col[i * 3 + 2] = tmpC.b;
    this.life[i] = this.maxLife[i] = e.life;
    this.size0[i] = e.size;
    this.size[i] = e.size;
    this.grow[i] = e.grow ?? 1;
    this.grav[i] = e.gravity ?? 0;
    this.drag[i] = e.drag ?? 0;
    this.a0[i] = e.alpha ?? 1;
    this.fadeIn[i] = e.fadeIn ?? 0;
    this.alpha[i] = e.fadeIn ? 0 : this.a0[i];
    this.active++;
  }

  update(dt: number): void {
    if (this.active <= 0) { this.active = 0; return; }
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      alive++;
      const k = 1 - this.life[i] / this.maxLife[i]; // 0..1 age
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02 && this.grav[i] > 0) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; this.vel[i * 3] *= 0.6; this.vel[i * 3 + 2] *= 0.6; }
      this.size[i] = this.size0[i] * (1 + (this.grow[i] - 1) * k);
      const fi = this.fadeIn[i];
      const fade = fi > 0 && k < fi ? k / fi : 1 - Math.max(0, (k - 0.55) / 0.45);
      this.alpha[i] = this.a0[i] * fade;
    }
    this.active = alive;
    for (const n of ['position', 'aColor', 'aSize', 'aAlpha']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.alpha.fill(0);
    this.size.fill(0);
    this.active = 0;
    for (const n of ['aSize', 'aAlpha']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ------------------------------------------------------------------ mesh effects

interface Effect {
  obj?: THREE.Object3D;
  t: number;
  dur: number;
  /** return false to end early */
  update(k: number, dt: number, e: Effect): boolean | void;
  realTime?: boolean;
}

const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const quadGeo = new THREE.PlaneGeometry(1, 1);

function addMat(map: THREE.Texture, color: ColorIn, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
}

// ------------------------------------------------------------------ projectile visuals

interface ProjVis {
  obj: THREE.Object3D;
  kind: string;
  h0: number;
  h1: number;
  color: number;
  trailT: number;
  lastX: number; lastY: number; lastZ: number;
  seen: boolean;
}

const PROJ_COLOR: Record<string, number> = {
  arrow: 0xffe6b0, bone: 0xd8ffe8, fireball: 0xff7a1a, fire: 0xff8a2a, frost: 0x8fe8ff, spit: 0x9dff3a, acid: 0xb6ff3a,
  arcane: 0xb07cff, holy: 0xffe680, corebolt: 0xc080ff, bolt: 0xb08cff,
};

const ZONE_COLOR: Record<Zone['kind'], number> = { poison: 0x7dff3a, fire: 0xff6a1a, holy: 0xffe080, smoke: 0x6a6070, frost: 0x8fe8ff };

export interface UnitAnchor { x: number; y: number; z: number }

export class Vfx {
  private engine: Engine;
  group = new THREE.Group();
  private add: ParticlePool;
  private norm: ParticlePool;
  private effects: Effect[] = [];
  private proj = new Map<number, ProjVis>();
  private zones = new Map<number, { obj: THREE.Mesh; ring: THREE.Mesh; z: Zone; emitT: number; seen: boolean }>();
  private flash = { t: 0, dur: 0, i: 0, color: new THREE.Color(), x: 0, y: 0, z: 0 };
  private glow = glowTexture();
  private ring = ringTexture();
  private disc = discTexture();
  private runes = runeCircleTexture();
  private arrowGeo: THREE.BufferGeometry;
  private boneGeo: THREE.BufferGeometry;
  private shardGeo: THREE.BufferGeometry;
  private blobGeo: THREE.BufferGeometry;
  private meteorGeo: THREE.BufferGeometry;
  /** units view supplies heights for projectile endpoints */
  heightAt: (x: number, y: number, target: boolean) => number = () => 0.7;
  coreTop = 1.6;

  constructor(engine: Engine) {
    this.engine = engine;
    engine.scene.add(this.group);
    const n = engine.quality === 'low' ? 900 : 2200;
    this.add = new ParticlePool(n, true);
    this.norm = new ParticlePool(Math.round(n * 0.5), false);
    this.group.add(this.add.points, this.norm.points);
    this.arrowGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.5, 4).rotateX(Math.PI / 2);
    const head = new THREE.ConeGeometry(0.045, 0.12, 4).rotateX(Math.PI / 2).translate(0, 0, 0.3);
    this.arrowGeo = mergeSimple([this.arrowGeo, head]);
    this.boneGeo = mergeSimple([
      new THREE.CylinderGeometry(0.035, 0.035, 0.36, 5).rotateZ(Math.PI / 2),
      new THREE.SphereGeometry(0.06, 6, 4).translate(0.19, 0, 0),
      new THREE.SphereGeometry(0.06, 6, 4).translate(-0.19, 0, 0),
    ]);
    this.shardGeo = new THREE.OctahedronGeometry(0.11, 0).scale(0.7, 0.7, 1.8);
    this.blobGeo = new THREE.IcosahedronGeometry(0.12, 1);
    this.meteorGeo = new THREE.DodecahedronGeometry(0.32, 0);
  }

  clear(): void {
    for (const e of this.effects) if (e.obj) this.disposeObj(e.obj);
    this.effects = [];
    for (const p of this.proj.values()) this.disposeObj(p.obj);
    this.proj.clear();
    for (const z of this.zones.values()) { this.disposeObj(z.obj); this.disposeObj(z.ring); }
    this.zones.clear();
    this.add.clear();
    this.norm.clear();
    this.flash.t = this.flash.dur = 0;
  }

  private disposeObj(o: THREE.Object3D): void {
    o.removeFromParent();
    o.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => x.dispose()); else m?.dispose();
    });
  }

  private addEffect(e: Effect): void {
    if (e.obj) this.group.add(e.obj);
    this.effects.push(e);
  }

  // ---------------------------------------------------------------- particle helpers

  spark(e: Emit): void { this.add.emit(e); }
  puff(e: Emit): void { this.norm.emit(e); }

  burst(x: number, y: number, z: number, color: ColorIn, count: number, speed: number, size = 0.12, life = 0.5, gravity = 0, up = 0.5): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      const u = (Math.random() - 0.3) * up;
      this.add.emit({ x, y, z, vx: Math.cos(a) * s, vy: u * speed * 2, vz: Math.sin(a) * s, color, size: size * rand(0.6, 1.3), life: life * rand(0.6, 1.2), gravity, drag: 1.5, grow: 0.3 });
    }
  }

  dust(x: number, z: number, color: ColorIn = 0x8a7a68, n = 10): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.norm.emit({ x: x + rand(-0.3, 0.3), y: 0.15 + Math.random() * 0.3, z: z + rand(-0.3, 0.3), vx: Math.cos(a) * rand(0.3, 1), vy: rand(0.2, 0.9), vz: Math.sin(a) * rand(0.3, 1), color, size: rand(0.3, 0.55), life: rand(0.6, 1.1), grow: 2, drag: 2, alpha: 0.55 });
    }
    for (let i = 0; i < n / 2; i++) this.norm.emit({ x, y: 0.4, z, vx: rand(-1.5, 1.5), vy: rand(1, 3), vz: rand(-1.5, 1.5), color: 0x4a4038, size: 0.07, life: 0.7, gravity: 9, alpha: 1 });
  }

  summonBurst(x: number, z: number, color: ColorIn): void {
    this.ringBurst(x, z, color, 1.4, 0.6);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, r = rand(0.1, 0.6);
      this.add.emit({ x: x + Math.cos(a) * r, y: 0.05, z: z + Math.sin(a) * r, vy: rand(1.2, 2.8), color, size: rand(0.08, 0.18), life: rand(0.6, 1.1), drag: 0.5, gravity: -0.5 });
    }
    this.light(x, 0.8, z, color, 3, 0.5);
  }

  // ---------------------------------------------------------------- shapes

  ringBurst(x: number, z: number, color: ColorIn, r: number, dur = 0.5, y = 0.06, r0 = 0.15): void {
    const m = new THREE.Mesh(planeGeo, addMat(this.ring, color, 1));
    m.position.set(x, y, z);
    m.renderOrder = 18;
    this.addEffect({
      obj: m, t: 0, dur,
      update: (k) => {
        const e = 1 - (1 - k) * (1 - k);
        m.scale.setScalar((r0 + (r - r0) * e) * 2);
        (m.material as THREE.MeshBasicMaterial).opacity = 1 - k * k;
      },
    });
  }

  groundGlow(x: number, z: number, color: ColorIn, r: number, dur = 0.6, peak = 1): void {
    const m = new THREE.Mesh(planeGeo, addMat(this.disc, color, peak));
    m.position.set(x, 0.05, z);
    m.scale.setScalar(r * 2);
    m.renderOrder = 17;
    this.addEffect({ obj: m, t: 0, dur, update: (k) => { (m.material as THREE.MeshBasicMaterial).opacity = peak * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85); } });
  }

  runeCircle(x: number, z: number, color: ColorIn, r: number, dur: number): void {
    const m = new THREE.Mesh(planeGeo, addMat(this.runes, color, 0));
    m.position.set(x, 0.06, z);
    m.scale.setScalar(r * 2);
    m.renderOrder = 17;
    this.addEffect({
      obj: m, t: 0, dur,
      update: (k) => {
        m.rotation.y = k * 1.5;
        (m.material as THREE.MeshBasicMaterial).opacity = k < 0.2 ? k / 0.2 : k > 0.75 ? (1 - k) / 0.25 : 1;
      },
    });
  }

  flare(x: number, y: number, z: number, color: ColorIn, size: number, dur = 0.3): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    s.position.set(x, y, z);
    s.renderOrder = 21;
    this.addEffect({ obj: s, t: 0, dur, update: (k) => { s.scale.setScalar(size * (0.6 + k * 0.8)); s.material.opacity = 1 - k; } });
  }

  /** A camera-facing strip between two points (beams, lightning segments). */
  beam(a: THREE.Vector3, b: THREE.Vector3, color: ColorIn, width: number, dur: number, jag = 0): void {
    const pts: THREE.Vector3[] = [a.clone()];
    const segs = jag > 0 ? Math.max(3, Math.round(a.distanceTo(b) * 3)) : 1;
    for (let i = 1; i < segs; i++) {
      const p = a.clone().lerp(b, i / segs);
      p.x += rand(-jag, jag); p.y += rand(-jag, jag) * 0.6; p.z += rand(-jag, jag);
      pts.push(p);
    }
    pts.push(b.clone());
    const g = new THREE.Group();
    const camDir = new THREE.Vector3();
    this.engine.iso.camera.getWorldDirection(camDir);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      for (const [w, c, o] of [[width * 3, color, 0.45], [width, 0xffffff, 1]] as [number, ColorIn, number][]) {
        const m = new THREE.Mesh(quadGeo, addMat(this.glowLineTex(), c, o));
        const dir = p1.clone().sub(p0);
        const len = dir.length();
        dir.normalize();
        const zAxis = camDir.clone().sub(dir.clone().multiplyScalar(camDir.dot(dir))).normalize().negate();
        const yAxis = new THREE.Vector3().crossVectors(zAxis, dir).normalize();
        m.matrixAutoUpdate = false;
        m.matrix.makeBasis(dir, yAxis, zAxis).scale(new THREE.Vector3(len + w * 0.5, w, 1)).setPosition(p0.clone().add(p1).multiplyScalar(0.5));
        m.renderOrder = 22;
        g.add(m);
      }
    }
    this.addEffect({
      obj: g, t: 0, dur,
      update: (k) => { g.children.forEach((c, i) => { ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (i % 2 ? 1 : 0.45) * (1 - k); }); },
    });
  }

  private lineTex: THREE.Texture | null = null;
  private glowLineTex(): THREE.Texture {
    if (this.lineTex) return this.lineTex;
    const c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const x = c.getContext('2d')!;
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 4, 64);
    this.lineTex = new THREE.CanvasTexture(c);
    return this.lineTex;
  }

  lightning(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: ColorIn = 0xa8d8ff): void {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    this.beam(a, b, color, 0.07, 0.22, 0.22);
    this.beam(a, b, color, 0.035, 0.16, 0.3);
    this.burst(x2, y2, z2, color, 10, 3, 0.1, 0.3);
    this.light(x2, y2 + 0.4, z2, color, 4, 0.18);
  }

  /** Real-time flash using the engine's reserved point light. */
  light(x: number, y: number, z: number, color: ColorIn, intensity: number, dur: number): void {
    const f = this.flash;
    const cur = f.dur > 0 ? f.i * (1 - f.t / f.dur) : 0;
    if (intensity < cur) return;
    f.t = 0; f.dur = dur; f.i = intensity; f.color.set(color); f.x = x; f.y = y; f.z = z;
  }

  // ---------------------------------------------------------------- composite effects

  explosion(x: number, z: number, r: number, color: ColorIn): void {
    this.flare(x, 0.5, z, color, 2.6 * r, 0.35);
    this.ringBurst(x, z, color, r * 1.15, 0.45);
    this.groundGlow(x, z, color, r, 0.8, 0.9);
    const n = Math.round(26 * Math.min(2, r));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(1.5, 4) * r;
      this.add.emit({ x, y: 0.3, z, vx: Math.cos(a) * s, vy: rand(1, 4), vz: Math.sin(a) * s, color: i % 3 ? color : 0xffe0a0, size: rand(0.12, 0.3), life: rand(0.3, 0.7), drag: 3, gravity: 3, grow: 0.4 });
    }
    for (let i = 0; i < n / 2; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(0.3, 1.2) * r;
      this.norm.emit({ x: x + Math.cos(a) * 0.2, y: 0.4, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * s, vy: rand(0.5, 1.4), vz: Math.sin(a) * s, color: 0x2a2228, size: rand(0.5, 0.9) * r, life: rand(0.8, 1.4), drag: 2, grow: 1.8, alpha: 0.5, fadeIn: 0.1 });
    }
    this.light(x, 0.8, z, color, 7 * Math.min(1.5, r), 0.35);
  }

  nova(x: number, z: number, r: number, color: ColorIn): void {
    this.ringBurst(x, z, color, r, 0.5);
    this.ringBurst(x, z, 0xffffff, r * 0.8, 0.35);
    this.groundGlow(x, z, color, r, 0.9, 0.7);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2, s = r * rand(2.2, 3);
      this.add.emit({ x, y: 0.3, z, vx: Math.cos(a) * s, vy: rand(0, 0.8), vz: Math.sin(a) * s, color, size: rand(0.1, 0.2), life: 0.45, drag: 3.5 });
    }
    this.light(x, 0.8, z, color, 5, 0.35);
  }

  slam(x: number, z: number, r: number, color: ColorIn): void {
    this.ringBurst(x, z, color, r, 0.45);
    this.dust(x, z, color, 18);
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(1, 3);
      this.norm.emit({ x, y: 0.1, z, vx: Math.cos(a) * s, vy: rand(2, 4), vz: Math.sin(a) * s, color: 0x5a5048, size: rand(0.08, 0.14), life: 0.8, gravity: 12 });
    }
  }

  breath(x: number, y: number, z: number, dir: number, r: number, color: ColorIn): void {
    let t = 0;
    this.addEffect({
      t: 0, dur: 0.55,
      update: (_k, dt) => {
        t += dt;
        const n = Math.round(60 * dt * 6);
        for (let i = 0; i < n; i++) {
          const a = dir + rand(-0.32, 0.32);
          const s = r * rand(2.2, 3.2);
          this.add.emit({ x, y, z, vx: Math.sin(a) * s, vy: rand(-0.6, 0.2), vz: Math.cos(a) * s, color: Math.random() < 0.3 ? 0xffe6a0 : color, size: rand(0.12, 0.22), life: rand(0.3, 0.42), drag: 1.2, grow: 3 });
        }
      },
    });
    this.light(x + Math.sin(dir) * r * 0.5, 0.7, z + Math.cos(dir) * r * 0.5, color, 5, 0.6);
  }

  meteor(x: number, z: number, r: number, color: ColorIn, fall = 0.55): void {
    const g = new THREE.Group();
    const rock = new THREE.Mesh(this.meteorGeo, new THREE.MeshBasicMaterial({ color: 0x2a1a14 }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    halo.scale.setScalar(1.4 * r);
    g.add(rock, halo);
    const sx = x - 2.5, sy = 9, sz = z - 1.5;
    const tele = new THREE.Mesh(planeGeo, addMat(this.ring, color, 0));
    tele.position.set(x, 0.05, z);
    tele.scale.setScalar(r * 2);
    this.group.add(tele);
    this.addEffect({
      obj: g, t: 0, dur: fall,
      update: (k) => {
        const e = k * k;
        g.position.set(sx + (x - sx) * e, sy + (0.2 - sy) * e, sz + (z - sz) * e);
        rock.rotation.x += 0.2; rock.rotation.y += 0.13;
        (tele.material as THREE.MeshBasicMaterial).opacity = 0.3 + k * 0.6;
        this.add.emit({ x: g.position.x, y: g.position.y, z: g.position.z, vx: rand(-0.3, 0.3), vy: rand(0, 0.5), vz: rand(-0.3, 0.3), color, size: 0.35 * r, life: 0.35, grow: 0.2 });
        if (k >= 0.999) this.disposeObj(tele);
      },
    });
    setTimeout(() => this.disposeObj(tele), fall * 1000 + 2000);
  }

  /** Dashes, pounces, teleports: a streak of particles from a to b. */
  streak(x1: number, z1: number, x2: number, z2: number, color: ColorIn, y = 0.5, n = 24): void {
    for (let i = 0; i < n; i++) {
      const k = i / n;
      this.add.emit({ x: x1 + (x2 - x1) * k + rand(-0.1, 0.1), y: y + rand(-0.2, 0.2), z: z1 + (z2 - z1) * k + rand(-0.1, 0.1), vy: rand(0, 0.4), color, size: rand(0.08, 0.16), life: rand(0.25, 0.5) + k * 0.2, drag: 2 });
    }
  }

  whirl(x: number, z: number, r: number, color: ColorIn, follow?: () => UnitAnchor | null): void {
    let ang = 0;
    this.addEffect({
      t: 0, dur: 0.7,
      update: (_k, dt) => {
        const p = follow?.() ?? { x, y: 0, z };
        ang += dt * 18;
        for (let i = 0; i < 4; i++) {
          const a = ang + (i * Math.PI) / 2;
          this.add.emit({ x: p.x + Math.cos(a) * r, y: 0.5 + rand(-0.1, 0.2), z: p.z + Math.sin(a) * r, vx: -Math.sin(a) * 2, vz: Math.cos(a) * 2, color, size: 0.14, life: 0.22, drag: 3 });
        }
      },
    });
    this.ringBurst(x, z, color, r, 0.6);
  }

  /** Inward spiral (gravity rune). */
  implode(x: number, z: number, r: number, color: ColorIn): void {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, d = r * rand(0.7, 1.1);
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      this.add.emit({ x: px, y: rand(0.1, 0.8), z: pz, vx: (x - px) * 2.2 - Math.sin(a) * 1.5, vz: (z - pz) * 2.2 + Math.cos(a) * 1.5, color, size: rand(0.08, 0.16), life: 0.45, drag: 0.5 });
    }
    this.ringBurst(x, z, color, 0.2, 0.5, 0.06, r);
    this.groundGlow(x, z, color, r, 0.7, 0.7);
    this.light(x, 0.6, z, color, 4, 0.4);
  }

  rising(x: number, z: number, color: ColorIn, r = 0.5, n = 16, speed = 1.6): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * r;
      this.add.emit({ x: x + Math.cos(a) * d, y: rand(0, 0.4), z: z + Math.sin(a) * d, vy: speed * rand(0.6, 1.2), color, size: rand(0.07, 0.15), life: rand(0.6, 1), drag: 0.4 });
    }
  }

  /** A soul wisp that rises and flies to the core. */
  soul(x: number, z: number, cx: number, cz: number): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0x9ad8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    s.scale.setScalar(0.5);
    const p0 = new THREE.Vector3(x, 0.6, z), p1 = new THREE.Vector3(x, 2.6, z), p2 = new THREE.Vector3(cx, this.coreTop + 0.5, cz);
    this.addEffect({
      obj: s, t: 0, dur: 1.6,
      update: (k) => {
        const a = p0.clone().lerp(p1, k), b = p1.clone().lerp(p2, k);
        s.position.copy(a.lerp(b, k));
        s.material.opacity = k > 0.85 ? (1 - k) / 0.15 : 1;
        this.add.emit({ x: s.position.x, y: s.position.y, z: s.position.z, color: 0x7ab8ff, size: 0.12, life: 0.35, vy: rand(-0.2, 0.2) });
      },
    });
  }

  /** Shield bubble that follows an anchor for a while. */
  bubble(anchor: () => UnitAnchor | null, color: ColorIn, r: number, dur: number): void {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    m.scale.setScalar(r);
    this.addEffect({
      obj: m, t: 0, dur,
      update: (k) => {
        const p = anchor();
        if (!p) return false;
        m.position.set(p.x, p.y + r * 0.6, p.z);
        (m.material as THREE.MeshBasicMaterial).opacity = 0.22 * (k < 0.1 ? k / 0.1 : k > 0.8 ? (1 - k) / 0.2 : 1) * (0.8 + 0.2 * Math.sin(k * 40));
      },
    });
  }

  /** A short "fire column" from the floor (flame trap). */
  column(x: number, z: number, color: ColorIn, h = 2, r = 0.35): void {
    let t = 0;
    this.addEffect({
      t: 0, dur: 0.6,
      update: (_k, dt) => {
        t += dt;
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2, d = Math.random() * r;
          this.add.emit({ x: x + Math.cos(a) * d, y: 0.05, z: z + Math.sin(a) * d, vy: h * rand(2, 3.4), color: Math.random() < 0.3 ? 0xffe0a0 : color, size: rand(0.15, 0.28), life: rand(0.25, 0.4), drag: 1.5, grow: 0.3 });
        }
      },
    });
    this.light(x, 0.9, z, color, 5, 0.6);
  }

  cloud(x: number, z: number, color: ColorIn, r = 1, n = 14): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * r * 0.6;
      this.norm.emit({ x: x + Math.cos(a) * d, y: rand(0.15, 0.5), z: z + Math.sin(a) * d, vx: Math.cos(a) * rand(0.3, 1), vy: rand(0.1, 0.5), vz: Math.sin(a) * rand(0.3, 1), color, size: rand(0.5, 0.9) * r, life: rand(0.9, 1.5), drag: 1.5, grow: 1.6, alpha: 0.4, fadeIn: 0.15 });
    }
  }

  shards(x: number, z: number, color: ColorIn, n = 10): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(1, 2.5);
      this.add.emit({ x, y: 0.4, z, vx: Math.cos(a) * s, vy: rand(1, 3), vz: Math.sin(a) * s, color, size: rand(0.07, 0.13), life: rand(0.4, 0.7), gravity: 7 });
    }
  }

  // ---------------------------------------------------------------- statuses

  /** Called periodically by the units view for a unit with a status. */
  statusTick(type: string, x: number, y: number, z: number, h: number, r: number): void {
    switch (type) {
      case 'burn':
        for (let i = 0; i < 2; i++) this.add.emit({ x: x + rand(-r, r) * 0.6, y: y + rand(0.1, h * 0.8), z: z + rand(-r, r) * 0.6, vy: rand(0.8, 1.6), color: Math.random() < 0.5 ? 0xff7a1a : 0xffc040, size: rand(0.1, 0.17), life: 0.4, grow: 0.3 });
        break;
      case 'poison':
        this.add.emit({ x: x + rand(-r, r) * 0.6, y: y + rand(0.1, h * 0.7), z: z + rand(-r, r) * 0.6, vy: rand(0.3, 0.7), color: 0x8dff3a, size: rand(0.07, 0.12), life: 0.7 });
        break;
      case 'curse':
        this.add.emit({ x: x + rand(-r, r) * 0.7, y: y + h * rand(0.3, 1), z: z + rand(-r, r) * 0.7, vy: rand(0.1, 0.4), color: 0xb04aff, size: rand(0.08, 0.14), life: 0.8, gravity: -0.3 });
        break;
      case 'slow':
        this.add.emit({ x: x + rand(-r, r), y: y + 0.05, z: z + rand(-r, r), vy: 0.2, color: 0x7ab8ff, size: 0.09, life: 0.6 });
        break;
      case 'freeze':
        this.add.emit({ x: x + rand(-r, r) * 0.8, y: y + rand(0, h), z: z + rand(-r, r) * 0.8, vy: -0.1, color: 0xc8f4ff, size: 0.07, life: 0.5 });
        break;
      case 'stun': {
        const a = performance.now() / 180;
        for (let i = 0; i < 3; i++) {
          const b = a + (i * Math.PI * 2) / 3;
          this.add.emit({ x: x + Math.cos(b) * 0.28, y: y + h + 0.12, z: z + Math.sin(b) * 0.28, color: 0xffe066, size: 0.1, life: 0.18 });
        }
        break;
      }
      case 'armorbreak':
        this.add.emit({ x: x + rand(-r, r) * 0.6, y: y + rand(0.2, h * 0.8), z: z + rand(-r, r) * 0.6, vy: -0.5, color: 0xff9a5a, size: 0.06, life: 0.5, gravity: 3 });
        break;
      case 'silence':
        this.add.emit({ x, y: y + h + 0.15, z, color: 0x9a8aff, size: 0.16, life: 0.25 });
        break;
      case 'haste':
        this.add.emit({ x: x + rand(-r, r), y: y + rand(0.1, 0.5), z: z + rand(-r, r), color: 0xffffa0, size: 0.07, life: 0.3 });
        break;
      case 'rage':
        this.add.emit({ x: x + rand(-r, r) * 0.7, y: y + rand(0.1, h), z: z + rand(-r, r) * 0.7, vy: 0.8, color: 0xff3a2a, size: 0.1, life: 0.4 });
        break;
      case 'fortify':
      case 'shield':
        this.add.emit({ x: x + rand(-r, r), y: y + rand(0.1, h), z: z + rand(-r, r), color: type === 'shield' ? 0xfff0a0 : 0xc8c8ff, size: 0.06, life: 0.35 });
        break;
      case 'taunt':
        this.add.emit({ x, y: y + h + 0.1, z, color: 0xff4a3a, size: 0.14, life: 0.2 });
        break;
    }
  }

  // ---------------------------------------------------------------- projectiles & zones (synced from the sim)

  syncProjectiles(sim: Sim): void {
    for (const v of this.proj.values()) v.seen = false;
    for (const p of sim.projectiles) {
      if (p.done) continue;
      let v = this.proj.get(p.id);
      if (!v) { v = this.makeProj(p); this.proj.set(p.id, v); }
      v.seen = true;
      this.placeProj(p, v);
    }
    for (const [id, v] of this.proj) {
      if (v.seen) continue;
      // arrived
      const x = v.lastX, y = v.lastY, z = v.lastZ;
      if (v.kind === 'arrow') this.burst(x, y, z, 0xfff0d0, 4, 1.5, 0.06, 0.2);
      else if (v.kind === 'bone') this.burst(x, y, z, 0xd8ffe8, 6, 2, 0.08, 0.3);
      else this.burst(x, y, z, v.color, 10, 2.4, 0.12, 0.35);
      this.disposeObj(v.obj);
      this.proj.delete(id);
    }
  }

  private makeProj(p: Projectile): ProjVis {
    const color = PROJ_COLOR[p.kind] ?? 0xffffff;
    let obj: THREE.Object3D;
    switch (p.kind) {
      case 'arrow':
        obj = new THREE.Mesh(this.arrowGeo, new THREE.MeshBasicMaterial({ color: 0xd8c8a8 }));
        break;
      case 'bone':
        obj = new THREE.Mesh(this.boneGeo, new THREE.MeshBasicMaterial({ color: 0xe8e4d4 }));
        break;
      case 'frost':
        obj = new THREE.Mesh(this.shardGeo, new THREE.MeshBasicMaterial({ color: 0xbff4ff, toneMapped: false }));
        break;
      case 'spit':
      case 'acid':
        obj = new THREE.Mesh(this.blobGeo, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
        break;
      default: {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        s.scale.setScalar(p.kind === 'fireball' ? 0.9 : p.kind === 'corebolt' ? 0.8 : 0.55);
        obj = s;
      }
    }
    this.group.add(obj);
    const h0 = p.kind === 'corebolt' ? this.coreTop : this.heightAt(p.sx, p.sy, false);
    return { obj, kind: p.kind, h0, h1: 0.5, color, trailT: 0, lastX: p.x, lastY: h0, lastZ: p.y, seen: true };
  }

  private placeProj(p: Projectile, v: ProjVis): void {
    v.h1 = p.target ? this.heightAt(p.target.x, p.target.y, true) : 0.3;
    const k = p.prog;
    const total = Math.hypot(p.tx - p.sx, p.ty - p.sy);
    const arcH = (p.arc > 0 ? p.arc : p.kind === 'arrow' ? 0.15 : 0.05) * total * 4 * k * (1 - k);
    const y = v.h0 + (v.h1 - v.h0) * k + arcH;
    const o = v.obj;
    const dx = p.x - v.lastX, dz = p.y - v.lastZ, dy = y - v.lastY;
    o.position.set(p.x, y, p.y);
    if (o instanceof THREE.Mesh) {
      if (p.kind === 'bone') { o.rotation.y += 0.5; o.rotation.z += 0.3; }
      else if (Math.abs(dx) + Math.abs(dz) > 1e-4) o.lookAt(p.x + dx, y + dy, p.y + dz);
    }
    // trails
    const n = p.kind === 'arrow' ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const f = i / n;
      const tx = v.lastX + dx * f, ty = v.lastY + dy * f, tz = v.lastZ + dz * f;
      if (p.kind === 'arrow') this.add.emit({ x: tx, y: ty, z: tz, color: 0xffe6b0, size: 0.05, life: 0.15, alpha: 0.6 });
      else if (p.kind === 'fireball' || p.kind === 'fire') this.add.emit({ x: tx, y: ty, z: tz, vx: rand(-0.2, 0.2), vy: rand(0.2, 0.6), vz: rand(-0.2, 0.2), color: Math.random() < 0.4 ? 0xffd080 : v.color, size: p.kind === 'fireball' ? 0.26 : 0.16, life: 0.3, grow: 0.3 });
      else this.add.emit({ x: tx, y: ty, z: tz, vx: rand(-0.15, 0.15), vy: rand(-0.1, 0.2), vz: rand(-0.15, 0.15), color: v.color, size: 0.12, life: 0.28, grow: 0.4 });
    }
    v.lastX = p.x; v.lastY = y; v.lastZ = p.y;
  }

  syncZones(sim: Sim, dt: number): void {
    for (const z of this.zones.values()) z.seen = false;
    for (const zone of sim.zones) {
      if (zone.t >= zone.dur) continue;
      let v = this.zones.get(zone.id);
      const color = ZONE_COLOR[zone.kind];
      if (!v) {
        const tex = zone.kind === 'holy' || zone.kind === 'frost' ? this.runes : this.disc;
        const obj = new THREE.Mesh(planeGeo, addMat(tex, color, 0));
        obj.position.set(zone.x, 0.045, zone.y);
        obj.scale.setScalar(zone.r * 2);
        obj.renderOrder = 16;
        const ring = new THREE.Mesh(planeGeo, addMat(this.ring, color, 0));
        ring.position.set(zone.x, 0.05, zone.y);
        ring.scale.setScalar(zone.r * 2);
        ring.renderOrder = 16;
        this.group.add(obj, ring);
        v = { obj, ring, z: zone, emitT: 0, seen: true };
        this.zones.set(zone.id, v);
      }
      v.seen = true;
      const k = zone.t / zone.dur;
      const fade = Math.min(1, zone.t / 0.3) * Math.min(1, (zone.dur - zone.t) / 0.5);
      const base = zone.kind === 'smoke' ? 0.15 : zone.kind === 'holy' ? 0.55 : 0.45;
      (v.obj.material as THREE.MeshBasicMaterial).opacity = base * fade;
      (v.ring.material as THREE.MeshBasicMaterial).opacity = 0.6 * fade;
      if (zone.kind === 'holy' || zone.kind === 'frost') v.obj.rotation.y = k * 2;
      v.emitT -= dt;
      if (v.emitT <= 0) {
        v.emitT = zone.kind === 'smoke' ? 0.05 : 0.07;
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * zone.r * 0.9;
        const px = zone.x + Math.cos(a) * d, pz = zone.y + Math.sin(a) * d;
        switch (zone.kind) {
          case 'poison':
            this.norm.emit({ x: px, y: 0.15, z: pz, vy: rand(0.1, 0.4), color: 0x5aa020, size: rand(0.5, 0.8), life: 1.2, grow: 1.5, alpha: 0.3, fadeIn: 0.2 });
            this.add.emit({ x: px, y: 0.05, z: pz, vy: rand(0.3, 0.8), color: 0x9dff3a, size: 0.08, life: 0.6 });
            break;
          case 'fire':
            this.add.emit({ x: px, y: 0.05, z: pz, vy: rand(0.8, 1.6), color: Math.random() < 0.4 ? 0xffd080 : 0xff6a1a, size: rand(0.14, 0.24), life: 0.4, grow: 0.3 });
            break;
          case 'holy':
            this.add.emit({ x: px, y: 0.05, z: pz, vy: rand(0.6, 1.2), color: 0xfff0a0, size: 0.09, life: 0.7 });
            break;
          case 'smoke':
            for (let i = 0; i < 2; i++) this.norm.emit({ x: px, y: rand(0.2, 0.8), z: pz, vx: rand(-0.3, 0.3), vy: rand(0.05, 0.3), vz: rand(-0.3, 0.3), color: 0x4a4450, size: rand(0.9, 1.4), life: 1.4, grow: 1.4, alpha: 0.5, fadeIn: 0.25 });
            break;
          case 'frost':
            this.add.emit({ x: px, y: 0.1, z: pz, vy: rand(0.1, 0.4), color: 0xc8f4ff, size: 0.08, life: 0.7 });
            break;
        }
      }
    }
    for (const [id, v] of this.zones) {
      if (v.seen) continue;
      this.disposeObj(v.obj);
      this.disposeObj(v.ring);
      this.zones.delete(id);
    }
  }

  // ---------------------------------------------------------------- frame

  /** gdt = game time step (0 when paused), dt = real time step. */
  update(gdt: number, dt: number, _t: number): void {
    const h = this.engine.height * this.engine.pixelRatio();
    const scale = h / (this.engine.iso.zoom || 10);
    this.add.mat.uniforms.uScale.value = scale;
    this.norm.mat.uniforms.uScale.value = scale;
    this.add.update(gdt);
    this.norm.update(gdt);
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      const step = e.realTime ? dt : gdt;
      e.t += step;
      const k = Math.min(1, e.t / e.dur);
      const r = e.update(k, step, e);
      if (k >= 1 || r === false) {
        if (e.obj) this.disposeObj(e.obj);
        this.effects.splice(i, 1);
      }
    }
    // flash light on the engine's reserved (last) point light
    const pool = this.engine.points;
    const L = pool[pool.length - 1];
    const f = this.flash;
    if (L) {
      if (f.dur > 0 && f.t < f.dur) {
        f.t += gdt;
        const k = Math.min(1, f.t / f.dur);
        L.position.set(f.x, f.y, f.z);
        L.color.copy(f.color);
        L.distance = 6;
        L.intensity = f.i * (1 - k) * (1 - k);
      } else L.intensity = 0;
    }
  }
}

function mergeSimple(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], ind: number[] = [];
  let off = 0;
  for (const g0 of gs) {
    const g = g0.index ? g0 : g0;
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nrm.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g.index) for (let i = 0; i < g.index.count; i++) ind.push(g.index.getX(i) + off);
    else for (let i = 0; i < p.count; i++) ind.push(i + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setIndex(ind);
  return out;
}
