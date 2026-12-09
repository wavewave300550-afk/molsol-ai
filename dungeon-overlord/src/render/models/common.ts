// Shared helpers for the procedural medium-poly models: materials, geometry builders
// and RigModel, the base class every unit model extends.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ActionKind, UnitModel } from './types';

// ---------- random ----------

export function rng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- materials ----------

export interface MatOpts {
  rough?: number;
  metal?: number;
  emissive?: number;
  emissiveIntensity?: number;
  flat?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  vertexColors?: boolean;
}

const matCache = new Map<string, THREE.Material>();

/** Cached stylized PBR material. Unit models clone these per instance (see RigModel.finalize). */
export function stdMat(color: number, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const key = `s|${color}|${o.rough ?? 0.85}|${o.metal ?? 0}|${o.emissive ?? 0}|${o.emissiveIntensity ?? 1}|${o.flat ?? true}|${o.transparent ?? false}|${o.opacity ?? 1}|${o.side ?? 0}|${o.vertexColors ?? false}`;
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: o.rough ?? 0.85,
      metalness: o.metal ?? 0,
      emissive: o.emissive ?? 0x000000,
      emissiveIntensity: o.emissiveIntensity ?? 1,
      flatShading: o.flat ?? true,
      transparent: o.transparent ?? false,
      opacity: o.opacity ?? 1,
      side: o.side ?? THREE.FrontSide,
      vertexColors: o.vertexColors ?? false,
    });
    matCache.set(key, m);
  }
  return m;
}

/** Unlit glowing material (eyes, runes, flames, crystals cores). */
export function glowMat(color: number, opacity = 1, additive = false): THREE.MeshBasicMaterial {
  const key = `g|${color}|${opacity}|${additive}`;
  let m = matCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1 || additive,
      opacity,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !additive && opacity >= 1,
      toneMapped: false,
    });
    matCache.set(key, m);
  }
  return m;
}

// ---------- geometry ----------

const geoCache = new Map<string, THREE.BufferGeometry>();
/** Memoise a geometry by key (geometries are shared between instances, never disposed per unit). */
export function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}

export function rbox(w: number, h: number, d: number, r = 0.03, seg = 2): THREE.BufferGeometry {
  return cachedGeo(`rb${w},${h},${d},${r},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01)));
}

export function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return cachedGeo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
}

export function sphere(r: number, ws = 10, hs = 8): THREE.BufferGeometry {
  return cachedGeo(`s${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
}

export function ico(r: number, detail = 0): THREE.BufferGeometry {
  return cachedGeo(`i${r},${detail}`, () => new THREE.IcosahedronGeometry(r, detail));
}

export function cyl(rt: number, rb: number, h: number, seg = 8, open = false): THREE.BufferGeometry {
  return cachedGeo(`c${rt},${rb},${h},${seg},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open));
}

export function cone(r: number, h: number, seg = 8): THREE.BufferGeometry {
  return cachedGeo(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg));
}

export function torus(r: number, tube: number, rs = 6, ts = 12, arc = Math.PI * 2): THREE.BufferGeometry {
  return cachedGeo(`t${r},${tube},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, tube, rs, ts, arc));
}

export function capsule(r: number, len: number, cap = 4, rad = 8): THREE.BufferGeometry {
  return cachedGeo(`cp${r},${len},${cap},${rad}`, () => new THREE.CapsuleGeometry(r, len, cap, rad));
}

/** Revolve a profile of [radius, y] points around Y. */
export function lathe(profile: [number, number][], seg = 10, key?: string): THREE.BufferGeometry {
  const make = () => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), seg);
  return key ? cachedGeo('l' + key, make) : make();
}

/** Randomly displace vertices for an organic / rocky look (welds vertices first so faces stay closed). */
export function jitter(geo: THREE.BufferGeometry, amount: number, seed = 1): THREE.BufferGeometry {
  let g = geo.clone();
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const r = rng(seed);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) + (r() - 0.5) * amount, p.getY(i) + (r() - 0.5) * amount, p.getZ(i) + (r() - 0.5) * amount);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Tapered tube along a smooth curve through `points`, radius going r0 -> r1.
 * Good for horns, tails, tentacles, tusks, curved spikes.
 */
export function taperTube(points: THREE.Vector3[], r0: number, r1: number, radial = 6, seg = 10, key?: string): THREE.BufferGeometry {
  const make = () => {
    const curve = new THREE.CatmullRomCurve3(points);
    const frames = curve.computeFrenetFrames(seg, false);
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const c = curve.getPointAt(u);
      const n = frames.normals[i];
      const b = frames.binormals[i];
      const r = r0 + (r1 - r0) * u;
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const cx = Math.cos(a) * r, sy = Math.sin(a) * r;
        pos.push(c.x + n.x * cx + b.x * sy, c.y + n.y * cx + b.y * sy, c.z + n.z * cx + b.z * sy);
      }
    }
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j, b2 = i * radial + ((j + 1) % radial);
        const c2 = (i + 1) * radial + j, d = (i + 1) * radial + ((j + 1) % radial);
        idx.push(a, c2, b2, b2, c2, d);
      }
    }
    // tip / base caps
    const tip = pos.length / 3;
    const end = curve.getPointAt(1);
    pos.push(end.x, end.y, end.z);
    for (let j = 0; j < radial; j++) idx.push(seg * radial + j, tip, seg * radial + ((j + 1) % radial));
    const base = pos.length / 3;
    const st = curve.getPointAt(0);
    pos.push(st.x, st.y, st.z);
    for (let j = 0; j < radial; j++) idx.push(j, (j + 1) % radial, base);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  return key ? cachedGeo('tt' + key, make) : make();
}

/** Curved horn pointing up (+Y) and curling toward +Z by `curl`. */
export function horn(len: number, r: number, curl = 0.4, key?: string): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, len * 0.4, curl * len * 0.15),
    new THREE.Vector3(0, len * 0.75, curl * len * 0.5),
    new THREE.Vector3(0, len * 0.95, curl * len * 1.0),
  ];
  return taperTube(pts, r, r * 0.08, 6, 8, key ? `h${key}` : `h${len},${r},${curl}`);
}

/**
 * Bat / dragon wing membrane in the XZ plane... built in the XY plane: the wing root is at the
 * origin and it spreads toward +X. Rotate the pivot around Z/Y to flap. Double sided.
 */
export function wingGeo(span: number, chord: number, fingers = 3, key?: string): THREE.BufferGeometry {
  return cachedGeo(`w${key ?? ''}${span},${chord},${fingers}`, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(span * 0.35, chord * 0.35);
    s.lineTo(span, chord * 0.15);
    // scalloped trailing edge between finger tips
    for (let i = fingers; i >= 0; i--) {
      const fx = (i / fingers) * span;
      const fy = -chord * (0.25 + 0.6 * (1 - i / fingers));
      const midx = ((i + 0.5) / fingers) * span;
      if (i < fingers) s.quadraticCurveTo(midx, fy * 0.55, fx, fy);
      else s.lineTo(fx, fy * 0.6);
    }
    s.lineTo(0, -chord * 0.2);
    s.lineTo(0, 0);
    const g = new THREE.ShapeGeometry(s, 3);
    return g;
  });
}

// ---------- scene graph helpers ----------

export function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  parent?: THREE.Object3D,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: number | [number, number, number],
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale !== undefined) {
    if (typeof scale === 'number') m.scale.setScalar(scale);
    else m.scale.set(scale[0], scale[1], scale[2]);
  }
  if (parent) parent.add(m);
  return m;
}

export function pivot(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ---------- animation curves ----------

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number) => { v = clamp01(v); return v * v * (3 - 2 * v); };
/** 0 -> wind back (-1 at 35%) -> strike (+1 at 55%) -> settle (0 at 100%) */
export function atkCurve(a: number): number {
  if (a < 0.35) return -smooth(a / 0.35);
  if (a < 0.55) return -1 + 2 * smooth((a - 0.35) / 0.2);
  return 1 - smooth((a - 0.55) / 0.45);
}
/** 0 -> 1 -> 0 hump */
export const hump = (a: number) => Math.sin(clamp01(a) * Math.PI);
/** charge up (0..0.6) then release (peak 1 at 0.7) and settle */
export function castCurve(a: number): number {
  if (a < 0.6) return smooth(a / 0.6) * 0.7;
  if (a < 0.72) return 0.7 + 0.3 * smooth((a - 0.6) / 0.12);
  return 1 - smooth((a - 0.72) / 0.28);
}

// ---------- RigModel ----------

export interface Pose {
  /** animation clock (stops while frozen) */
  t: number;
  dt: number;
  /** 0 idle .. 1 walking/running */
  move: number;
  /** gait phase (radians), advances with movement speed */
  phase: number;
  /** current one-shot action, null when none */
  act: ActionKind | null;
  /** 0..1 progress of act */
  a: number;
  /** 1 right after being hit, decays to 0 */
  hit: number;
  /** 0 alive .. 1 death animation finished */
  dead: number;
  stun: boolean;
}

interface MatRec { m: THREE.Material & { emissive?: THREE.Color; emissiveIntensity?: number; opacity: number; transparent: boolean }; e: THREE.Color; ei: number; op: number; tr: boolean }

const DUR: Record<ActionKind, number> = { attack: 0.5, skill: 0.85, hit: 0.28, death: 1.1, revive: 0.8 };

/**
 * Base for unit models. Subclasses build their mesh hierarchy under `this.body`
 * (feet at y = 0, facing +Z), call `this.finalize(height, radius)` at the end of the
 * constructor, and implement `pose()` to set joint rotations every frame.
 */
export abstract class RigModel implements UnitModel {
  root = new THREE.Group();
  /** animated container: subclasses put everything in here */
  body = new THREE.Group();
  height = 1;
  radius = 0.3;
  muzzle: THREE.Object3D = new THREE.Object3D();
  /** how the generic death looks: fall over, melt (slimes) or crumble (constructs, bones) */
  protected deathStyle: 'fall' | 'melt' | 'crumble' = 'fall';
  /** gait cycles per tile moved; quadrupeds ~0.9, humanoids ~1.2 */
  protected gaitRate = 1.2;

  private mats: MatRec[] = [];
  private speed = 0;
  private moveBlend = 0;
  private phase = 0;
  private clock = Math.random() * 10;
  private act: ActionKind | null = null;
  private actT = 0;
  private actDur = 1;
  private hitT = 0;
  private deadT = -1;
  private reviving = -1;
  private stunned = false;
  private frozen = false;
  private stealth = false;
  private flashCol = new THREE.Color();
  private flashT = 0;
  private flashStr = 1;
  private baseScale = 1;

  constructor() {
    this.root.add(this.body);
    this.body.add(this.muzzle);
  }

  /** Call once after building: clones materials per instance and enables shadows. */
  protected finalize(height: number, radius: number): void {
    this.height = height;
    this.radius = radius;
    const cloned = new Map<THREE.Material, THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = false;
      const src = m.material as THREE.Material;
      let c = cloned.get(src);
      if (!c) {
        c = src.clone();
        cloned.set(src, c);
        const r = c as MatRec['m'];
        this.mats.push({ m: r, e: r.emissive ? r.emissive.clone() : new THREE.Color(), ei: r.emissiveIntensity ?? 1, op: r.opacity, tr: r.transparent });
      }
      m.material = c;
    });
    this.baseScale = this.root.scale.x;
  }

  /** Uniform scale applied on top of the model (boss / tier sizing). */
  setScale(s: number): void {
    this.root.scale.setScalar(s);
    this.baseScale = s;
    this.height *= s;
    this.radius *= s;
  }

  setMoving(speed: number): void { this.speed = speed; }

  play(kind: ActionKind, speed = 1): void {
    if (kind === 'death') {
      this.deadT = 0;
      this.act = null;
      this.reviving = -1;
      return;
    }
    if (kind === 'revive') {
      this.reviving = 0;
      return;
    }
    if (this.deadT >= 0) return;
    if (kind === 'hit') {
      this.hitT = 1;
      if (this.act) return; // don't interrupt attacks with the flinch, the flinch layers on top
    }
    this.act = kind;
    this.actT = 0;
    this.actDur = DUR[kind] / Math.max(0.3, speed);
  }

  setStunned(on: boolean): void { this.stunned = on; }
  setFrozen(on: boolean): void { this.frozen = on; }
  setStealth(on: boolean): void { this.stealth = on; }

  flash(color: number, strength = 1): void {
    this.flashCol.setHex(color);
    this.flashT = 1;
    this.flashStr = strength;
  }

  update(dt: number, _t: number): void {
    const adt = this.frozen ? 0 : dt;
    this.clock += adt;
    const target = this.speed > 0.05 && this.deadT < 0 ? 1 : 0;
    this.moveBlend += (target - this.moveBlend) * Math.min(1, adt * 8);
    this.phase += adt * this.speed * this.gaitRate * Math.PI * 2;
    if (this.act) {
      this.actT += adt / this.actDur;
      if (this.actT >= 1) { this.act = null; this.actT = 0; }
    }
    this.hitT = Math.max(0, this.hitT - adt / DUR.hit);
    let dead = 0;
    if (this.deadT >= 0) {
      this.deadT = Math.min(1, this.deadT + adt / DUR.death);
      dead = this.deadT;
      if (this.reviving >= 0) {
        this.reviving += adt / DUR.revive;
        dead = Math.max(0, 1 - this.reviving);
        if (this.reviving >= 1) { this.deadT = -1; this.reviving = -1; dead = 0; }
      }
    }

    // reset generic transforms, then let the species pose its joints
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.scale.set(1, 1, 1);
    this.pose({
      t: this.clock, dt: adt, move: this.moveBlend, phase: this.phase,
      act: this.act, a: this.actT, hit: this.hitT, dead, stun: this.stunned,
    });

    // generic hit recoil and stun wobble on top
    if (this.hitT > 0 && dead === 0) this.body.rotation.x -= this.hitT * 0.18;
    if (this.stunned && dead === 0 && !this.frozen) {
      this.body.rotation.z += Math.sin(this.clock * 9) * 0.06;
    }
    if (dead > 0) this.applyDeath(dead);

    // materials: flash / stealth / fade
    this.flashT = Math.max(0, this.flashT - dt * 5);
    const fade = dead > 0.55 ? 1 - (dead - 0.55) / 0.45 : 1;
    const stealthOp = this.stealth ? 0.32 + Math.sin(this.clock * 6) * 0.06 : 1;
    const op = Math.min(fade, stealthOp);
    for (const r of this.mats) {
      if (r.m.emissive) {
        if (this.frozen) {
          r.m.emissive.setRGB(0.25, 0.55, 0.75);
          r.m.emissiveIntensity = 0.6;
        } else if (this.flashT > 0) {
          r.m.emissive.copy(r.e).lerp(this.flashCol, this.flashT);
          r.m.emissiveIntensity = r.ei + this.flashT * 1.2 * this.flashStr;
        } else {
          r.m.emissive.copy(r.e);
          r.m.emissiveIntensity = r.ei;
        }
      }
      const o = r.op * op;
      r.m.opacity = o;
      const tr = r.tr || o < 0.999;
      if (r.m.transparent !== tr) { r.m.transparent = tr; r.m.needsUpdate = true; }
    }
  }

  private applyDeath(d: number): void {
    const e = smooth(d * 1.4);
    if (this.deathStyle === 'melt') {
      this.body.scale.set(1 + e * 0.5, Math.max(0.08, 1 - e * 0.92), 1 + e * 0.5);
    } else if (this.deathStyle === 'crumble') {
      this.body.rotation.x += e * 0.5;
      this.body.position.y -= e * 0.25 * this.height / this.baseScale;
      this.body.scale.y *= 1 - e * 0.55;
    } else {
      this.body.rotation.z += e * (Math.PI / 2) * 0.92;
      this.body.position.y += hump(Math.min(1, d * 1.4)) * 0.08 - e * 0.05;
      this.body.position.x += e * this.radius * 0.6 / this.baseScale;
    }
  }

  /** Set joint rotations for this frame. `this.body` has been reset to identity. */
  protected abstract pose(p: Pose): void;

  dispose(): void {
    for (const r of this.mats) r.m.dispose();
    this.root.removeFromParent();
  }
}
