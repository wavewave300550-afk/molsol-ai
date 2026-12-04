import {
  AdditiveBlending,
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  type ColorRepresentation,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  Euler,
  Group,
  LinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  Quaternion,
  RGBAFormat,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { cartoon, type GlowingCartoonMaterial, glowingCartoon } from "../../render/materials.ts";
import { clamp01, easeInOutSine, easeOutBack, easeOutCubic, easeOutElastic, Spring, window01 } from "../../utils/easing.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { soilMoundGeometry } from "../parts/soil.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import type { PlantMood, PlantSpecies } from "../types.ts";

/**
 * BURST BALSAM: a garden balsam (Impatiens balsamina) character, and the
 * garden's one-shot firecracker.
 *
 * A juicy, slightly see-through green stem with rosy nodes rises from a soil
 * mound, wrapped in a spiral of slim, finely toothed leaves. Camellia-like
 * double flowers (hot pink and magenta with white streaks, one blush-white)
 * sit in the leaf axils, and around the top hang the famous plump, fuzzy,
 * spindle-shaped seed pods. The biggest pod is the head: a cheeky, fizzy
 * face with a curly "fuse" of a tip, wearing a ruff of leaves.
 *
 * Personality: excitable and mischievous; it can barely keep still. It
 * bounces, fidgets, giggles to itself (shoulders shaking), and grins wide
 * when a zombie comes near. When the fuse is lit, every pod swells up
 * dramatically, ripens and glows, the plant squashes down like a coiled
 * spring and holds its breath with puffed cheeks... then BURSTS: the pods
 * split, their valves curl back like springs, and seeds, petals, flowers,
 * leaves and pod shells fly in every direction until nothing is left but a
 * scorched little mound.
 *
 * Every piece (leaf, flower, pod, seed, loose petal) rides its own bone of a
 * single skeleton, so the whole plant draws in a handful of calls and still
 * flies apart piece by piece.
 *
 * Damage is never shown as numbers: leaves tear and droop, flowers drop off
 * one by one, the colour fades to straw and the eyes grow tired. Defeat (if
 * it is eaten before it can burst) is a sad deflate into the soil.
 */

const C = {
  stemBase: 0x4f9e36,
  stemTip: 0x86d05a,
  stemStripe: 0xc4ee92,
  node: 0xe2405f,
  stemBlush: 0xc83f5a,
  juice: 0xa6e46c,
  leaf: { base: 0x3fa53a, light: 0x8fdc5c, mid: 0xc8f29c, rim: 0x27742b, petiole: 0x8ccb5a },
  podDark: 0x56a43e,
  podLight: 0xa6de62,
  podStripe: 0xeefcc4,
  podSeam: 0x2f7a2f,
  podTip: 0xc2e87a,
  podInner: 0xf3f8d6,
  podInnerEdge: 0xcfe9a2,
  hair: 0xf4fbe4,
  seed: 0x5b3a1f,
  seedLight: 0x9a6a3c,
  pith: 0xeaf3c8,
  sepal: 0x4f9e3c,
  blush: 0xff7fa0,
  mouth: 0x5a1026,
  tongue: 0xff6d8e,
  teeth: 0xfffaf0,
  brow: 0x2c6a2a,
  lid: 0x8fd762,
  lash: 0x285f27,
  iris: 0x3b7a2c,
  fuse: 0xff5a2c,
  fuseBase: 0x9fd86a,
} as const;

interface FlowerPalette {
  deep: number;
  body: number;
  tip: number;
  streak: number;
}
const PALETTES = {
  magenta: { deep: 0x9c0d4a, body: 0xe4207a, tip: 0xff5ea4, streak: 0xfff2f8 },
  rose: { deep: 0xc0144f, body: 0xff3b86, tip: 0xff8ec0, streak: 0xffffff },
  blush: { deep: 0xff4d8c, body: 0xffd2e4, tip: 0xfffafd, streak: 0xff3f86 },
} as const satisfies Record<string, FlowerPalette>;

/** How the plant's colours turn as it is eaten (toon materials can only darken, so a warm glow helps). */
const WILT = {
  foliage: new Color(0xf0cf7c),
  flowers: new Color(0xd9b0a0),
  pods: new Color(0xe9d690),
  glow: new Color(0x3a2a04),
} as const;
const WHITE = new Color(0xffffff);
/** Ripening during the fuse: green pods turn golden and glow hot from inside. */
const RIPE = new Color(0xffb88a);
const HOT = new Color(0xff4a1c);
const JUICE = new Color(C.juice);
const SCORCH = new Color(0x4a3328);
const EMBER = new Color(0xff5a14);
const _c = new Color();
const _c2 = new Color();

// --- A small geometry builder: colours, glow, skinning, relative morph targets -----

interface MorphPoint {
  readonly p: Vector3;
  readonly n: Vector3;
}
interface GridPoint {
  p: Vector3;
  c: Color;
  glow: number;
  /** Morph-target positions (null = same as the base shape). */
  m?: readonly (Vector3 | null)[];
}

const _e1 = new Vector3();
const _e2 = new Vector3();
const _fn = new Vector3();
const _n = new Vector3();
const _nm = new Matrix3();

/**
 * Collects vertices (position, normal, colour, `glow`, a two-bone skin
 * binding and any number of morph targets) and builds one indexed geometry,
 * so a plant made of a hundred pieces still draws in a single call.
 */
class Geo {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly glows: number[] = [];
  readonly skins: number[] = [];
  readonly morphP: number[][];
  readonly morphN: number[][];
  readonly index: number[] = [];
  readonly morphCount: number;

  constructor(morphCount: number) {
    this.morphCount = morphCount;
    this.morphP = Array.from({ length: morphCount }, () => []);
    this.morphN = Array.from({ length: morphCount }, () => []);
  }

  get count(): number {
    return this.glows.length;
  }

  vertex(p: Vector3, n: Vector3, c: Color, glow: number, morphs?: readonly (MorphPoint | null | undefined)[]): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(c.r, c.g, c.b);
    this.glows.push(glow);
    this.skins.push(0, 0, 0);
    for (let m = 0; m < this.morphCount; m++) {
      const t = morphs?.[m];
      const mp = t ? t.p : p;
      const mn = t ? t.n : n;
      this.morphP[m]!.push(mp.x, mp.y, mp.z);
      this.morphN[m]!.push(mn.x, mn.y, mn.z);
    }
    return this.count - 1;
  }

  /**
   * A (nu+1)×(nv+1) sheet of vertices from `at(i, j)`, two triangles per cell.
   * Normals come from the sheet's own faces, for the base shape and for every
   * morph. The winding flips if needed so the middle faces `facing`.
   */
  grid(nu: number, nv: number, at: (i: number, j: number) => GridPoint, facing?: Vector3): number {
    const cols = nv + 1;
    const pts: GridPoint[] = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pts.push(at(i, j));
    const tris: number[] = [];
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        tris.push(a, d, b, b, d, e);
      }
    }
    const normalsFor = (pos: (k: number) => Vector3): Vector3[] => {
      const out = pts.map(() => new Vector3());
      for (let t = 0; t < tris.length; t += 3) {
        const pa = pos(tris[t]!);
        _e1.subVectors(pos(tris[t + 1]!), pa);
        _e2.subVectors(pos(tris[t + 2]!), pa);
        _fn.crossVectors(_e1, _e2);
        out[tris[t]!]!.add(_fn);
        out[tris[t + 1]!]!.add(_fn);
        out[tris[t + 2]!]!.add(_fn);
      }
      return out.map((n) => (n.lengthSq() > 1e-24 ? n.normalize() : n.set(0, 1, 0)));
    };
    const base = normalsFor((k) => pts[k]!.p);
    const morphNormals = Array.from({ length: this.morphCount }, (_, m) =>
      pts.some((pt) => pt.m?.[m]) ? normalsFor((k) => pts[k]!.m?.[m] ?? pts[k]!.p) : base,
    );
    let flip = false;
    if (facing) {
      const mid = Math.floor(nu / 2) * cols + Math.floor(nv / 2);
      flip = base[mid]!.dot(facing) < 0;
    }
    const start = this.count;
    pts.forEach((pt, k) => {
      const n = flip ? base[k]!.clone().negate() : base[k]!;
      const morphs = morphNormals.map((normals, m) => {
        const mn = flip ? normals[k]!.clone().negate() : normals[k]!;
        return { p: pt.m?.[m] ?? pt.p, n: mn };
      });
      this.vertex(pt.p, n, pt.c, pt.glow, morphs);
    });
    for (let t = 0; t < tris.length; t += 3) {
      if (flip) this.index.push(start + tris[t]!, start + tris[t + 2]!, start + tris[t + 1]!);
      else this.index.push(start + tris[t]!, start + tris[t + 1]!, start + tris[t + 2]!);
    }
    return start;
  }

  /** Adds a three.js geometry. `morph(slot, p, n, i)` may move vertex i in a morph (null = stays). */
  addMesh(
    g: BufferGeometry,
    o: {
      matrix?: Matrix4;
      color?: ColorRepresentation;
      glow?: number | ((p: Vector3) => number);
      morph?: (slot: number, p: Vector3, n: Vector3, i: number) => MorphPoint | null;
    } = {},
  ): number {
    const pos = g.attributes.position!;
    if (!g.attributes.normal) g.computeVertexNormals();
    const nor = g.attributes.normal!;
    const col = g.attributes.color;
    const tint = new Color(o.color ?? 0xffffff);
    if (o.matrix) _nm.getNormalMatrix(o.matrix);
    const start = this.count;
    const c = new Color();
    const morphs: (MorphPoint | null)[] = [];
    for (let i = 0; i < pos.count; i++) {
      const p = new Vector3().fromBufferAttribute(pos, i);
      const n = new Vector3().fromBufferAttribute(nor, i);
      if (o.matrix) {
        p.applyMatrix4(o.matrix);
        n.applyMatrix3(_nm).normalize();
      }
      if (col) c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).multiply(tint);
      else c.copy(tint);
      const glow = typeof o.glow === "function" ? o.glow(p) : (o.glow ?? 0);
      morphs.length = 0;
      for (let m = 0; m < this.morphCount; m++) morphs.push(o.morph ? o.morph(m, p, n, i) : null);
      this.vertex(p, n, c, glow, morphs);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(start + g.index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.index.push(start + i);
    return start;
  }

  /** Copies another builder's vertices in, transformed (morph targets too), bound to one bone. */
  append(src: Geo, matrix: Matrix4, bone: number): void {
    _nm.getNormalMatrix(matrix);
    const start = this.count;
    const p = new Vector3();
    const n = new Vector3();
    const c = new Color();
    const morphs = Array.from({ length: this.morphCount }, () => ({ p: new Vector3(), n: new Vector3() }));
    for (let i = 0; i < src.count; i++) {
      p.fromArray(src.positions, i * 3).applyMatrix4(matrix);
      n.fromArray(src.normals, i * 3).applyMatrix3(_nm).normalize();
      c.fromArray(src.colors, i * 3);
      for (let m = 0; m < this.morphCount; m++) {
        const target = morphs[m]!;
        if (m < src.morphCount) {
          target.p.fromArray(src.morphP[m]!, i * 3).applyMatrix4(matrix);
          target.n.fromArray(src.morphN[m]!, i * 3).applyMatrix3(_nm).normalize();
        } else {
          target.p.copy(p);
          target.n.copy(n);
        }
      }
      this.vertex(p, n, c, src.glows[i]!, morphs);
    }
    for (const k of src.index) this.index.push(start + k);
    this.skinRange(start, bone);
  }

  /** Binds vertices from `start` to the end to bone a (and b with weight w). */
  skinRange(start: number, a: number, b = a, w = 0): void {
    for (let i = start; i < this.count; i++) this.setSkin(i, a, b, w);
  }

  setSkin(i: number, a: number, b: number, w: number): void {
    this.skins[i * 3] = a;
    this.skins[i * 3 + 1] = b;
    this.skins[i * 3 + 2] = w;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const n = this.count;
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.colors), 3));
    g.setAttribute("glow", new BufferAttribute(new Float32Array(this.glows), 1));
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      skinIndex[i * 4] = this.skins[i * 3]!;
      skinIndex[i * 4 + 1] = this.skins[i * 3 + 1]!;
      skinWeight[i * 4] = 1 - this.skins[i * 3 + 2]!;
      skinWeight[i * 4 + 1] = this.skins[i * 3 + 2]!;
    }
    g.setAttribute("skinIndex", new BufferAttribute(skinIndex, 4));
    g.setAttribute("skinWeight", new BufferAttribute(skinWeight, 4));
    if (this.morphCount > 0) {
      g.morphTargetsRelative = true;
      g.morphAttributes.position = this.morphP.map((a) => new BufferAttribute(Float32Array.from(a, (v, k) => v - this.positions[k]!), 3));
      g.morphAttributes.normal = this.morphN.map((a) => new BufferAttribute(Float32Array.from(a, (v, k) => v - this.normals[k]!), 3));
    }
    g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** A tapered tube along a curve, as a grid (so it gets morphs and colours like everything else). */
function tube(
  geo: Geo,
  curve: CatmullRomCurve3,
  segments: number,
  radial: number,
  radius: (u: number) => number,
  paint: (u: number, angle: number, out: Color) => { c: Color; glow: number },
  morph?: (u: number, p: Vector3) => (Vector3 | null)[],
): number {
  const frames = Array.from({ length: segments + 1 }, (_, i) => {
    const u = i / segments;
    const point = curve.getPointAt(u);
    const tangent = curve.getTangentAt(u).normalize();
    const side = Math.abs(tangent.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    const normal = new Vector3().crossVectors(side, tangent).normalize();
    const binormal = new Vector3().crossVectors(tangent, normal).normalize();
    return { u, point, normal, binormal };
  });
  const mid = frames[Math.floor(segments / 2)]!;
  const facing = mid.normal.clone().multiplyScalar(Math.cos((Math.floor(radial / 2) / radial) * Math.PI * 2)).addScaledVector(mid.binormal, Math.sin((Math.floor(radial / 2) / radial) * Math.PI * 2));
  return geo.grid(
    segments,
    radial,
    (i, j) => {
      const f = frames[i]!;
      const angle = (j / radial) * Math.PI * 2;
      const r = radius(f.u);
      const p = f.point.clone().addScaledVector(f.normal, Math.cos(angle) * r).addScaledVector(f.binormal, Math.sin(angle) * r);
      const { c, glow } = paint(f.u, angle, new Color());
      return { p, c, glow, m: morph?.(f.u, p) };
    },
    facing,
  );
}

const Y = new Vector3(0, 1, 0);

/** A rotation taking +Y to `dir`, then turning by `roll` about it. */
function alongY(dir: Vector3, roll = 0): Quaternion {
  const d = dir.clone().normalize();
  return new Quaternion().setFromAxisAngle(d, roll).multiply(new Quaternion().setFromUnitVectors(Y, d));
}

/** A rotation taking +X to `dir` with +Y as close to up as possible (leaves and petals), then a roll. */
function alongX(dir: Vector3, roll = 0): Quaternion {
  const x = dir.clone().normalize();
  const up = Math.abs(x.y) > 0.98 ? new Vector3(1, 0, 0) : Y;
  const y = up.clone().addScaledVector(x, -up.dot(x)).normalize();
  const z = new Vector3().crossVectors(x, y);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  return new Quaternion().setFromAxisAngle(x, roll).multiply(q);
}

const dirFrom = (az: number, pitch: number) => new Vector3(Math.sin(pitch) * Math.cos(az), Math.cos(pitch), Math.sin(pitch) * Math.sin(az));

// --- Pods: plump, fuzzy, five-valved spindles that burst into coils -----------------

interface PodShape {
  readonly length: number;
  readonly radius: number;
  /** Where the pod starts along its axis (the stalk below it). */
  readonly base: number;
  /** Azimuth of the middle of valve 0. */
  readonly az: number;
  /** Profile exponent: lower is plumper (rounder shoulders), higher is more spindle-like. */
  readonly plump: number;
}

const VALVES = 5;
const VALVE = (Math.PI * 2) / VALVES;
/** Morph slots of the pod mesh. */
const M_HALF = 0;
const M_FULL = 1;
const M_PUFF = 2;
const M_GRIN = 3;
const POD_MORPHS = 4;
/** Morph slot of the foliage and flower meshes. */
const M_WILT = 0;

const profileMax = new Map<number, number>();
function profileNorm(plump: number): number {
  let max = profileMax.get(plump);
  if (max === undefined) {
    max = 0;
    for (let i = 0; i <= 400; i++) {
      const s = i / 400;
      max = Math.max(max, Math.pow(Math.sin(Math.PI * s), plump) * (1 - 0.22 * s));
    }
    profileMax.set(plump, max);
  }
  return max;
}

/** Radius of a pod at s (0 at the stalk → 1 at the beak): a plump spindle drawn out into a short beak. */
function podRadius(shape: PodShape, s: number): number {
  const body = (Math.pow(Math.max(0, Math.sin(Math.PI * s)), shape.plump) * (1 - 0.22 * s)) / profileNorm(shape.plump);
  const beak = 1 - 0.38 * smoothstep(0.7, 1, s);
  return shape.radius * body * beak;
}

/** Signed angle from the middle of the nearest valve, and that valve's index. */
function valveOf(shape: PodShape, theta: number): { k: number; d: number } {
  const x = (theta - shape.az) / VALVE;
  const k = Math.round(x);
  return { k: ((k % VALVES) + VALVES) % VALVES, d: (x - k) * VALVE };
}

function podPoint(shape: PodShape, s: number, theta: number, out: Vector3): Vector3 {
  const { d } = valveOf(shape, theta);
  const f = d / (VALVE / 2);
  const env = Math.sqrt(Math.max(0, Math.sin(Math.PI * s)));
  // Each valve bulges a little; the seams between them sink in.
  const r = podRadius(shape, s) * (1 + 0.035 * (1 - f * f) * env - 0.05 * Math.pow(Math.abs(f), 8) * env);
  return out.set(r * Math.cos(theta), shape.base + s * shape.length, r * Math.sin(theta));
}

const _pa = new Vector3();
const _pb = new Vector3();
function podNormal(shape: PodShape, s: number, theta: number, out: Vector3): Vector3 {
  const e = 2e-3;
  const sc = Math.min(1 - e, Math.max(e, s));
  podPoint(shape, sc + e, theta, _pa);
  podPoint(shape, sc - e, theta, _pb);
  _e1.subVectors(_pa, _pb);
  podPoint(shape, sc, theta + e, _pa);
  podPoint(shape, sc, theta - e, _pb);
  _e2.subVectors(_pa, _pb);
  return out.crossVectors(_e1, _e2).normalize();
}

/** The curled-back shape of a pod's valves: the spine and how far each point has turned. */
interface CurlTable {
  readonly u: Float32Array;
  readonly v: Float32Array;
  readonly turn: Float32Array;
  /** How much the valve narrows as it coils (0 keeps its width), so the curls read as springs. */
  readonly pinch: number;
}
const CURL_N = 120;
/** Below this the valves stay joined to the stalk; above it they peel back and coil. */
const HINGE = 0.1;
/** How far the beak end of a valve turns when fully coiled (radians). */
const CURL_TURN = Math.PI * 2.2;

function curlTable(shape: PodShape, amount: number, pinch: number): CurlTable {
  const N = CURL_N;
  const u0 = new Float32Array(N + 1);
  const v0 = new Float32Array(N + 1);
  const len = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    u0[i] = podRadius(shape, s);
    v0[i] = shape.base + s * shape.length;
    if (i > 0) len[i] = len[i - 1]! + Math.hypot(u0[i]! - u0[i - 1]!, v0[i]! - v0[i - 1]!);
  }
  const h = Math.ceil(HINGE * N);
  const span = Math.max(1e-6, len[N]! - len[h]!);
  // Curvature grows towards the tip, so the valve rolls up like a clock spring.
  const k1 = CURL_TURN / (3 * span);
  const k2 = (2 * CURL_TURN) / (3 * span * span);
  const u = new Float32Array(N + 1);
  const v = new Float32Array(N + 1);
  const turn = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) {
    if (i <= h) {
      u[i] = u0[i]!;
      v[i] = v0[i]!;
      continue;
    }
    const x = len[i]! - len[h]!;
    turn[i] = amount * (k1 * x + k2 * x * x);
    const a = (turn[i]! + turn[i - 1]!) / 2;
    const du = u0[i]! - u0[i - 1]!;
    const dv = v0[i]! - v0[i - 1]!;
    // Each step of the spine, turned outwards by the curl so far.
    u[i] = u[i - 1]! + du * Math.cos(a) + dv * Math.sin(a);
    v[i] = v[i - 1]! - du * Math.sin(a) + dv * Math.cos(a);
  }
  return { u, v, turn, pinch };
}

function sampleCurl(table: CurlTable, s: number): { u: number; v: number; turn: number } {
  const x = Math.min(1, Math.max(0, s)) * CURL_N;
  const i = Math.min(CURL_N - 1, Math.floor(x));
  const f = x - i;
  return {
    u: table.u[i]! + (table.u[i + 1]! - table.u[i]!) * f,
    v: table.v[i]! + (table.v[i + 1]! - table.v[i]!) * f,
    turn: table.turn[i]! + (table.turn[i + 1]! - table.turn[i]!) * f,
  };
}

/**
 * Where a point riding on valve k (at spine position s) goes when the valve
 * curls: it keeps its offset from the valve's spine, turned with it.
 */
function curlPoint(table: CurlTable, shape: PodShape, k: number, s: number, x: Vector3, out: Vector3): Vector3 {
  const theta = shape.az + k * VALVE;
  const ex = Math.cos(theta);
  const ez = Math.sin(theta);
  const su = podRadius(shape, s);
  const sv = shape.base + Math.min(1, Math.max(0, s)) * shape.length;
  const ox = x.x - su * ex;
  const oy = x.y - sv;
  const oz = x.z - su * ez;
  const narrow = 1 - table.pinch * smoothstep(HINGE, 0.85, s);
  const a = (ox * ex + oz * ez) * narrow;
  const c = (-ox * ez + oz * ex) * narrow;
  const curl = sampleCurl(table, s);
  const cos = Math.cos(curl.turn);
  const sin = Math.sin(curl.turn);
  const a2 = a * cos + oy * sin;
  const b2 = -a * sin + oy * cos;
  const U = curl.u + a2;
  return out.set(U * ex - c * ez, curl.v + b2, U * ez + c * ex);
}

function curlVector(table: CurlTable, shape: PodShape, k: number, s: number, n: Vector3, out: Vector3): Vector3 {
  const theta = shape.az + k * VALVE;
  const ex = Math.cos(theta);
  const ez = Math.sin(theta);
  const a = n.x * ex + n.z * ez;
  const c = -n.x * ez + n.z * ex;
  const turn = sampleCurl(table, s).turn;
  const a2 = a * Math.cos(turn) + n.y * Math.sin(turn);
  const b2 = -a * Math.sin(turn) + n.y * Math.cos(turn);
  return out.set(a2 * ex - c * ez, b2, a2 * ez + c * ex).normalize();
}

// --- The head: the biggest pod, with the face ---------------------------------------

/** Where the face looks, around the head's axis (from +X towards +Z): mostly at the camera, a little up the lane. */
const FACE_AZ = 1.12;
/** The head leans back on its neck so the face looks up at the high game camera. */
const HEAD_TILT = 0.24;
const HEAD: PodShape = { length: 0.5, radius: 0.205, base: 0.035, az: FACE_AZ, plump: 0.7 };
const EYE_S = 0.53;
const EYE_DELTA = 0.4;
const EYE_RADIUS = 0.078;
const BROW_S = 0.715;
const BROW_DELTA = 0.42;
const MOUTH_S = 0.36;
const PUFF = 0.095;
/** How much the cheeks lift when it grins (the grinning mouth and brows sit on the lifted surface). */
const GRIN_CHEEK = 0.22;
/** The head grows from these shapes when its pods ripen. */
const HALF_CURL = 0.42;

interface MouthShape {
  /** Half-width (radians around the head). */
  w: number;
  /** Depth of the open grin (in s). */
  h: number;
  /** How far the corners curl up (in s). */
  lift: number;
  /** Lopsidedness: one corner higher than the other (a cheeky smirk). */
  skew: number;
}
const MOUTH = {
  base: { w: 0.46, h: 0.1, lift: 0.026, skew: 0.016 },
  grin: { w: 0.56, h: 0.15, lift: 0.042, skew: 0.01 },
  puff: { w: 0.13, h: 0.04, lift: -0.012, skew: 0 },
} as const satisfies Record<string, MouthShape>;

/** How strongly a point on the head belongs to the face (keeps veins and hairs off it). */
function faceMask(s: number, theta: number): number {
  let d = theta - FACE_AZ;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.exp(-Math.pow(Math.abs(d) / 0.95, 4) - Math.pow(Math.abs(s - 0.5) / 0.36, 4));
}

/** The cheeks: where the head bulges when it holds its breath. */
function cheekBump(s: number, theta: number): number {
  let d = theta - FACE_AZ;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const cheeks = Math.exp(-(((s - 0.38) / 0.14) ** 2) - (((Math.abs(d) - 0.62) / 0.36) ** 2));
  const lip = 0.45 * Math.exp(-(((s - 0.34) / 0.07) ** 2) - ((d / 0.25) ** 2));
  return Math.min(1, cheeks + lip);
}

function headPoint(s: number, theta: number, puff: number, out: Vector3): Vector3 {
  podPoint(HEAD, s, theta, out);
  if (puff > 0) {
    const b = cheekBump(s, theta);
    if (b > 1e-4) out.addScaledVector(podNormal(HEAD, s, theta, _n), PUFF * puff * b);
  }
  return out;
}

const _hp1 = new Vector3();
const _hp2 = new Vector3();
function headNormal(s: number, theta: number, puff: number, out: Vector3): Vector3 {
  const e = 2e-3;
  headPoint(s + e, theta, puff, _hp1);
  headPoint(s - e, theta, puff, _hp2);
  _e1.subVectors(_hp1, _hp2);
  headPoint(s, theta + e, puff, _hp1);
  headPoint(s, theta - e, puff, _hp2);
  _e2.subVectors(_hp1, _hp2);
  return out.crossVectors(_e1, _e2).normalize();
}

/** Eye centres in the eye frame (x towards the face, z across it). */
function eyeCenters(): { centers: Vector3[]; faceAngle: number } {
  const normal = new Vector3();
  const centers = [-1, 1].map((side) => {
    const theta = FACE_AZ + side * EYE_DELTA;
    const p = podPoint(HEAD, EYE_S, theta, new Vector3());
    const n = podNormal(HEAD, EYE_S, theta, new Vector3());
    normal.add(n);
    return p.addScaledVector(n, -EYE_RADIUS * 0.32).applyAxisAngle(Y, FACE_AZ);
  });
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  centers.forEach((c) => c.set(x, y, c.z));
  normal.normalize().applyAxisAngle(Y, FACE_AZ);
  return { centers, faceAngle: Math.atan2(normal.y, normal.x) + 0.08 };
}

interface PodSpec {
  shape: PodShape;
  rows: number;
  cols: number;
  innerRows: number;
  innerCols: number;
  hairs: number;
  seeds: number;
  seed: number;
  /** The head pod gets the face. */
  face?: { eyes: CartoonEyes; eyeFrame: Matrix4 };
}

function podColor(shape: PodShape, s: number, theta: number, face: boolean, out: Color): Color {
  const { d } = valveOf(shape, theta);
  const f = Math.abs(d / (VALVE / 2));
  const env = smoothstep(0.05, 0.22, s) * (1 - smoothstep(0.84, 0.98, s));
  out.set(C.podDark).lerp(_c.set(C.podLight), 0.2 + 0.8 * smoothstep(0.03, 0.42, s));
  out.lerp(_c.set(C.podTip), smoothstep(0.78, 1, s) * 0.75);
  const fm = face ? faceMask(s, theta) : 0;
  out.lerp(_c.set(C.podStripe), 0.42 * (1 - smoothstep(0, 0.4, f)) * env * (1 - 0.85 * fm));
  out.lerp(_c.set(C.podSeam), 0.62 * smoothstep(0.8, 1, f) * env * (1 - 0.75 * fm));
  if (face) {
    // A light, clean face and rosy cheeks.
    out.lerp(_c.set(C.podLight), 0.3 * fm);
    for (const side of [-1, 1]) {
      let dd = theta - (FACE_AZ + side * 0.66);
      dd = Math.atan2(Math.sin(dd), Math.cos(dd));
      out.lerp(_c.set(C.blush), 0.62 * Math.exp(-((dd / 0.2) ** 2) - (((s - 0.4) / 0.06) ** 2)));
    }
  }
  out.offsetHSL(0, 0, (valueNoise3(Math.cos(theta) * 3, s * 9, Math.sin(theta) * 3, 7) - 0.5) * 0.06);
  return out;
}

/** One pod in its own space: axis +Y, the stalk from the origin. Morphs: half curl, full curl, puff, grin. */
function podPiece(o: PodSpec): Geo {
  const geo = new Geo(POD_MORPHS);
  const sh = o.shape;
  const half = curlTable(sh, HALF_CURL, 0.25);
  const full = curlTable(sh, 1, 0.6);
  const tables = [half, full];
  const rng = new Random(o.seed);
  const isHead = !!o.face;

  // Valves: five plump strips, each its own sheet so it can peel away.
  for (let k = 0; k < VALVES; k++) {
    const centre = sh.az + k * VALVE;
    const outward = new Vector3(Math.cos(centre), 0, Math.sin(centre));
    geo.grid(
      o.rows,
      o.cols,
      (i, j) => {
        const s = i / o.rows;
        const theta = centre - VALVE / 2 + (j / o.cols) * VALVE;
        const p = podPoint(sh, s, theta, new Vector3());
        const c = podColor(sh, s, theta, isHead, new Color());
        const { d } = valveOf(sh, theta);
        const seam = smoothstep(0.75, 1, Math.abs(d / (VALVE / 2)));
        let glow = 0.55 - 0.3 * seam + 0.35 * smoothstep(0.75, 1, s);
        if (isHead) glow -= 0.25 * faceMask(s, theta);
        const m: (Vector3 | null)[] = [curlPoint(half, sh, k, s, p, new Vector3()), curlPoint(full, sh, k, s, p, new Vector3()), null, null];
        if (isHead) {
          const b = cheekBump(s, theta);
          if (b > 1e-3) {
            const n = podNormal(sh, s, theta, new Vector3());
            m[M_PUFF] = p.clone().addScaledVector(n, PUFF * b);
            m[M_GRIN] = p.clone().addScaledVector(n, PUFF * GRIN_CHEEK * b);
          }
        }
        return { p, c, glow, m };
      },
      outward,
    );
    // The pale, juicy lining (seen when the valves peel back).
    const thick = sh.radius * 0.07;
    geo.grid(
      o.innerRows,
      o.innerCols,
      (i, j) => {
        const s = i / o.innerRows;
        const theta = centre - VALVE / 2 + (j / o.innerCols) * VALVE;
        const outer = podPoint(sh, s, theta, new Vector3());
        const r = Math.hypot(outer.x, outer.z);
        const k2 = r > 1e-6 ? Math.max(0, r - thick) / r : 0;
        const p = new Vector3(outer.x * k2, outer.y, outer.z * k2);
        const edge = smoothstep(0.6, 1, Math.abs(j / o.innerCols - 0.5) * 2);
        const c = new Color(C.podInner).lerp(_c.set(C.podInnerEdge), edge * 0.8);
        return { p, c, glow: 0.9, m: [curlPoint(half, sh, k, s, p, new Vector3()), curlPoint(full, sh, k, s, p, new Vector3()), null, null] };
      },
      outward.clone().negate(),
    );
  }

  // Soft pale hairs, swept towards the beak (kept off the face).
  const hair = new ConeGeometry(1, 1, 4, 1, true);
  hair.translate(0, 0.5, 0);
  const hairLength = 0.012 + sh.radius * 0.16;
  for (let placed = 0, attempt = 0; placed < o.hairs && attempt < o.hairs * 20; attempt++) {
    const s = rng.range(0.08, 0.93);
    const theta = rng.range(0, Math.PI * 2);
    if (isHead && faceMask(s, theta) > 0.08) continue;
    const at = podPoint(sh, s, theta, new Vector3());
    const n = podNormal(sh, s, theta, new Vector3());
    const dir = n.clone().addScaledVector(Y, 0.9).normalize();
    const len = hairLength * rng.range(0.7, 1.15);
    const matrix = new Matrix4().compose(at.addScaledVector(n, -0.002), alongY(dir), new Vector3(len * 0.07, len, len * 0.07));
    const { k } = valveOf(sh, theta);
    geo.addMesh(hair, {
      matrix,
      color: C.hair,
      glow: 0.45,
      morph: (slot, p, nn) =>
        slot < 2 ? { p: curlPoint(tables[slot]!, sh, k, s, p, new Vector3()), n: curlVector(tables[slot]!, sh, k, s, nn, new Vector3()) } : null,
    });
    placed++;
  }

  // Inside: a pale column with a ring of seeds (they vanish as the pod bursts: the flying seeds take over).
  const vanish = (centre: Vector3) => (slot: number, _p: Vector3, n: Vector3) => (slot < 2 ? { p: centre, n } : null);
  const columnCentre = new Vector3(0, sh.base + sh.length * 0.5, 0);
  const column = new CylinderGeometry(sh.radius * 0.14, sh.radius * 0.14, sh.length * 0.62, 6, 1);
  geo.addMesh(column, { matrix: new Matrix4().makeTranslation(columnCentre.x, columnCentre.y, columnCentre.z), color: C.pith, glow: 0.5, morph: vanish(columnCentre) });
  const seedBall = new SphereGeometry(sh.radius * 0.22, 6, 5);
  for (let i = 0; i < o.seeds; i++) {
    const s = 0.3 + 0.2 * (i % 3);
    const theta = sh.az + VALVE / 2 + i * VALVE * 1.37;
    const r = podRadius(sh, s) * 0.45;
    const centre = new Vector3(Math.cos(theta) * r, sh.base + s * sh.length, Math.sin(theta) * r);
    geo.addMesh(seedBall, { matrix: new Matrix4().makeTranslation(centre.x, centre.y, centre.z), color: C.seed, glow: 0.05, morph: vanish(centre) });
  }

  // The stalk and a little knot where it meets the pod.
  const stalk = new CylinderGeometry(sh.radius * 0.17, sh.radius * 0.22, sh.base + 0.012, 6, 1, true);
  geo.addMesh(stalk, { matrix: new Matrix4().makeTranslation(0, (sh.base + 0.012) / 2 - 0.006, 0), color: C.stemTip, glow: 0.4 });
  const knot = new SphereGeometry(sh.radius * 0.26, 7, 5);
  knot.scale(1, 0.7, 1);
  geo.addMesh(knot, { matrix: new Matrix4().makeTranslation(0, sh.base + 0.004, 0), color: C.sepal, glow: 0.2 });

  if (o.face) addFace(geo, o.face.eyes, o.face.eyeFrame, tables);
  return geo;
}

/** The face on the head pod: eyes, brows, a lopsided grin, a calyx collar and the curly "fuse" tip. */
function addFace(geo: Geo, eyes: CartoonEyes, eyeFrame: Matrix4, tables: CurlTable[]): void {
  const sh = HEAD;
  const curled = (slot: number, s: number, theta: number) => {
    const p = podPoint(sh, s, theta, new Vector3());
    return curlPoint(tables[slot]!, sh, valveOf(sh, theta).k, s, p, new Vector3());
  };

  // Eye whites (pupils and lids are separate meshes that follow the head). They shrink away as the pod bursts.
  const eyeAt = [-1, 1].map((side) => podPoint(sh, EYE_S, FACE_AZ + side * EYE_DELTA, new Vector3()));
  const eyeCurled = [0, 1].map((slot) => [-1, 1].map((side) => curled(slot, EYE_S, FACE_AZ + side * EYE_DELTA)));
  geo.addMesh(eyes.scleraGeometry, {
    matrix: eyeFrame,
    glow: 0,
    morph: (slot, p, n) => {
      if (slot >= 2) return null;
      const side = p.distanceToSquared(eyeAt[0]!) < p.distanceToSquared(eyeAt[1]!) ? 0 : 1;
      return { p: eyeCurled[slot]![side]!, n };
    },
  });

  // Brows: one cheekily raised; both furrow when it holds its breath, both jump up when it grins.
  const brow = new SphereGeometry(1, 10, 6);
  const browMatrix = (side: number, s: number, tilt: number, puff: number) => {
    const theta = FACE_AZ + side * BROW_DELTA;
    const p = headPoint(s, theta, puff, new Vector3());
    const n = headNormal(s, theta, puff, new Vector3());
    const across = new Vector3(-Math.sin(theta), 0, Math.cos(theta));
    const up = new Vector3().crossVectors(n, across).normalize();
    const basis = new Matrix4().makeBasis(across, up, n);
    return new Matrix4()
      .setPosition(p.addScaledVector(n, 0.006))
      .multiply(basis)
      .multiply(new Matrix4().makeRotationZ(tilt))
      .multiply(new Matrix4().makeScale(0.052, 0.016, 0.014));
  };
  for (const side of [-1, 1]) {
    // side +1 is the viewer's left; that brow is the raised, cheeky one.
    const cheeky = side > 0;
    const base = browMatrix(side, BROW_S + (cheeky ? 0.035 : 0), side * (cheeky ? -0.32 : 0.12), 0);
    const puff = browMatrix(side, BROW_S - 0.05, side * -0.55, 1);
    const grin = browMatrix(side, BROW_S + 0.05, side * -0.2, GRIN_CHEEK);
    const curledCentre = [0, 1].map((slot) => curled(slot, BROW_S, FACE_AZ + side * BROW_DELTA));
    const v = new Vector3();
    const nn = new Vector3();
    const nMatrix = new Matrix3();
    const pos = brow.attributes.position!;
    const nor = brow.attributes.normal!;
    geo.addMesh(brow, {
      matrix: base,
      color: C.brow,
      glow: 0.05,
      morph: (slot, _p, n, i) => {
        if (slot < 2) return { p: curledCentre[slot]!, n };
        const m = slot === M_PUFF ? puff : grin;
        nMatrix.getNormalMatrix(m);
        return { p: v.fromBufferAttribute(pos, i).applyMatrix4(m).clone(), n: nn.fromBufferAttribute(nor, i).applyMatrix3(nMatrix).normalize().clone() };
      },
    });
  }

  // The mouth: a lopsided open grin with a row of teeth and a tongue, drawn onto the surface.
  const mouthPoint = (shape: MouthShape, a: number, b: number, puff: number) => {
    const theta = FACE_AZ + a * shape.w;
    const corner = shape.lift * a * a + shape.skew * a;
    const top = MOUTH_S + corner + 0.012 * (1 - a * a);
    const bottom = MOUTH_S + corner - shape.h * Math.pow(1 - a * a, 0.8);
    const s = top + (bottom - top) * b;
    const p = headPoint(s, theta, puff, new Vector3());
    return p.addScaledVector(headNormal(s, theta, puff, _n), 0.0035);
  };
  const mouthCentre = [0, 1].map((slot) => curled(slot, MOUTH_S - 0.04, FACE_AZ));
  const ROWS = 6;
  const COLS = 14;
  geo.grid(
    ROWS,
    COLS,
    (i, j) => {
      const b = i / ROWS;
      const a = -1 + (2 * j) / COLS;
      const p = mouthPoint(MOUTH.base, a, b, 0);
      const c = new Color(C.mouth);
      const aa = Math.abs(a);
      if (i <= 1 && aa < 0.78) c.lerp(_c.set(C.teeth), i === 0 ? 0.95 : 0.35);
      if (i >= 4 && aa < 0.55) c.lerp(_c.set(C.tongue), (i === ROWS ? 0.9 : 0.75) * (1 - smoothstep(0.25, 0.55, aa)));
      return { p, c, glow: 0.08, m: [mouthCentre[0]!, mouthCentre[1]!, mouthPoint(MOUTH.puff, a, b, 1), mouthPoint(MOUTH.grin, a, b, GRIN_CHEEK)] };
    },
    new Vector3(Math.cos(FACE_AZ), 0, Math.sin(FACE_AZ)),
  );

  // The curly tip: a wick-like tendril that glows hot while the fuse burns.
  const top = new Vector3(0, sh.base + sh.length - 0.004, 0);
  const back = new Vector3(-Math.cos(FACE_AZ), 0, -Math.sin(FACE_AZ));
  const curlPts: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const phi = u * Math.PI * 1.55;
    const rho = 0.055 * (1 - 0.55 * u);
    const centre = top.clone().addScaledVector(Y, 0.04).addScaledVector(back, 0.012);
    curlPts.push(centre.clone().addScaledVector(Y, -Math.cos(phi) * rho + 0.015 * u).addScaledVector(back, Math.sin(phi) * rho));
  }
  curlPts[0]!.copy(top);
  const tipCurve = new CatmullRomCurve3(curlPts);
  const tipCurled = [0, 1].map((slot) => curled(slot, 0.99, FACE_AZ + Math.PI));
  tube(
    geo,
    tipCurve,
    22,
    5,
    (u) => 0.016 * (1 - 0.6 * u) + 0.002,
    (u, _a, out) => ({ c: out.set(C.fuseBase).lerp(_c.set(C.fuse), smoothstep(0.45, 1, u)), glow: 0.6 + 2.2 * smoothstep(0.55, 1, u) }),
    () => [tipCurled[0]!, tipCurled[1]!, null, null],
  );

  // A collar of little sepals where the head sits on the stem.
  const sepal = new ConeGeometry(0.03, 0.09, 5);
  sepal.scale(1, 1, 0.45);
  sepal.translate(0, 0.045, 0);
  for (let k = 0; k < 5; k++) {
    const az = FACE_AZ + Math.PI / 5 + (k / 5) * Math.PI * 2;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const dir = out.clone().multiplyScalar(0.85).add(new Vector3(0, 0.8, 0)).normalize();
    // Flat side towards the head.
    const zAxis = out.clone().addScaledVector(dir, -out.dot(dir)).normalize();
    const xAxis = new Vector3().crossVectors(dir, zAxis);
    const m = new Matrix4().makeBasis(xAxis, dir, zAxis).setPosition(out.clone().multiplyScalar(0.035).setY(0.01));
    geo.addMesh(sepal, { matrix: m, color: C.sepal, glow: 0.25 });
  }
}

// --- Leaves: slim, finely toothed lances ---------------------------------------------

interface LeafSpec {
  length: number;
  width: number;
  arch: number;
  droop: number;
  seed: number;
}

/** A lance-shaped leaf with a serrated margin: petiole from the origin, blade along +X, facing +Y. */
function leafPiece(o: LeafSpec): Geo {
  const geo = new Geo(1);
  const L = o.length;
  const W = o.width;
  const P = 0.045;
  const nu = 22;
  const nv = 6;
  const base = new Color(C.leaf.base);
  const light = new Color(C.leaf.light);
  const mid = new Color(C.leaf.mid);
  const rim = new Color(C.leaf.rim);
  geo.grid(
    nu,
    nv,
    (i, j) => {
      const u = i / nu;
      const v = -1 + (2 * j) / nv;
      const av = Math.abs(v);
      let hw = (W / 2) * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.7))), 0.9);
      let x = P + L * u;
      // Fine teeth along the margin, leaning towards the tip.
      if (av > 0.99 && i > 0 && i < nu) {
        const tooth = i % 2 === 0 ? 0.16 : -0.04;
        hw *= 1 + tooth * smoothstep(0.04, 0.2, u) * (1 - smoothstep(0.86, 1, u));
        if (i % 2 === 0) x += L * 0.012;
      }
      const z = v * hw;
      const y = L * (o.arch * Math.sin(Math.PI * u) - o.droop * u * u) + 0.14 * hw * av * (1 - u * 0.5);
      const p = new Vector3(x, y, z);
      const c = new Color().copy(base).lerp(light, 0.2 + 0.55 * (1 - av) * (1 - 0.5 * u));
      c.lerp(mid, (1 - smoothstep(0.0, 0.34, av)) * 0.65 * (1 - 0.4 * u));
      c.lerp(rim, smoothstep(0.7, 1, av) * 0.45);
      c.offsetHSL(0, 0, (valueNoise3(x * 9, z * 9, o.seed, o.seed) - 0.5) * 0.05);
      // Wilting: the blade sags, shrivels and tears into ragged notches.
      const tear = av > 0.3 ? smoothstep(0.42, 0.7, valueNoise3(u * 7.5, o.seed * 1.7, av * 0.5, 13)) * 0.75 * av : 0;
      const hw2 = hw * (0.8 - tear);
      const wilted = new Vector3(
        P + L * u * 0.94,
        L * (o.arch * 0.3 * Math.sin(Math.PI * u) - (o.droop + 0.42) * u * u) - 0.35 * hw2 * av,
        v * hw2,
      );
      return { p, c, glow: 0.1, m: [wilted] };
    },
    Y,
  );
  const petiole = new CylinderGeometry(0.009, 0.014, P + 0.012, 5, 1, true);
  petiole.rotateZ(-Math.PI / 2);
  petiole.translate((P + 0.012) / 2 - 0.006, 0, 0);
  geo.addMesh(petiole, { color: C.leaf.petiole, glow: 0.3 });
  return geo;
}

// --- Flowers: camellia-like doubles ----------------------------------------------------

interface PetalSpec {
  length: number;
  width: number;
  cup: number;
  rise: number;
  reflex: number;
  palette: FlowerPalette;
  /** Across-position of a white streak (null = none). */
  streak: number | null;
}

/** One rounded petal: base at the origin, along +X, upper face +Y. `wilt` places its wilted twin. */
function addPetal(geo: Geo, matrix: Matrix4, wilt: Matrix4, o: PetalSpec): void {
  const nu = 4;
  const nv = 4;
  const deep = new Color(o.palette.deep);
  const body = new Color(o.palette.body);
  const tip = new Color(o.palette.tip);
  const streak = new Color(o.palette.streak);
  geo.grid(
    nu,
    nv,
    (i, j) => {
      const u = i / nu;
      const v = -1 + (2 * j) / nv;
      const hw = (o.width / 2) * (0.2 + 0.8 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u * 0.96 + 0.02, 1.5))), 0.5));
      const local = new Vector3(o.length * u, o.length * (o.rise * u - o.reflex * u * u) + o.cup * hw * v * v, v * hw);
      const p = local.clone().applyMatrix4(matrix);
      const c = deep.clone().lerp(body, smoothstep(0, 0.5, u)).lerp(tip, smoothstep(0.55, 1, u) * 0.8);
      if (o.streak !== null) c.lerp(streak, (1 - smoothstep(0.2, 0.55, Math.abs(v - o.streak))) * smoothstep(0.15, 0.55, u) * 0.85);
      const shrunk = new Vector3(local.x * 0.85, local.y * 0.6, local.z * 0.7).applyMatrix4(wilt);
      return { p, c, glow: 0.45, m: [shrunk] };
    },
    new Vector3(0, 1, 0).transformDirection(matrix),
  );
}

interface FlowerSpec {
  radius: number;
  palette: FlowerPalette;
  pedicel: number;
  seed: number;
}

/** A double flower facing +Y at the end of a short stalk from the origin. */
function flowerPiece(o: FlowerSpec): Geo {
  const geo = new Geo(1);
  const rng = new Random(o.seed);
  const R = o.radius;
  const head = new Vector3(0, o.pedicel, 0);
  // Stalk and a small green cup.
  const stalk = new CylinderGeometry(0.008, 0.011, o.pedicel, 5, 1, true);
  geo.addMesh(stalk, { matrix: new Matrix4().makeTranslation(0, o.pedicel / 2, 0), color: C.stemTip, glow: 0.35 });
  const cup = new SphereGeometry(R * 0.32, 8, 5);
  cup.scale(1, 0.6, 1);
  geo.addMesh(cup, { matrix: new Matrix4().makeTranslation(head.x, head.y - R * 0.06, head.z), color: C.sepal, glow: 0.2 });
  // Rings of petals, from the wide outer skirt to the tight rosebud centre.
  const rings = [
    { n: 7, len: 1.0, wid: 0.95, tilt: 1.38, cup: 0.25, rise: 0.05, reflex: 0.18, r0: 0.08 },
    { n: 6, len: 0.84, wid: 0.85, tilt: 1.08, cup: 0.32, rise: 0.05, reflex: 0.1, r0: 0.06 },
    { n: 5, len: 0.66, wid: 0.72, tilt: 0.72, cup: 0.42, rise: 0.0, reflex: 0.05, r0: 0.04 },
    { n: 4, len: 0.44, wid: 0.58, tilt: 0.32, cup: 0.5, rise: 0.0, reflex: -0.05, r0: 0.02 },
  ];
  rings.forEach((ring, r) => {
    const offset = rng.range(0, Math.PI * 2);
    for (let k = 0; k < ring.n; k++) {
      const az = offset + (k / ring.n) * Math.PI * 2 + rng.range(-0.12, 0.12);
      const tilt = ring.tilt + rng.range(-0.08, 0.08);
      const place = (t: number) =>
        new Matrix4()
          .makeTranslation(head.x, head.y + r * R * 0.05, head.z)
          .multiply(new Matrix4().makeRotationY(az))
          .multiply(new Matrix4().makeTranslation(ring.r0 * R, 0, 0))
          .multiply(new Matrix4().makeRotationZ(Math.PI / 2 - t));
      addPetal(geo, place(tilt), place(Math.min(2.4, tilt + 0.55 + 0.25 * (3 - r))), {
        length: ring.len * R,
        width: ring.wid * R,
        cup: ring.cup,
        rise: ring.rise,
        reflex: ring.reflex,
        palette: o.palette,
        streak: rng.chance(r === 0 ? 0.6 : 0.4) ? rng.range(-0.35, 0.35) : null,
      });
    }
  });
  return geo;
}

/** A single loose petal, centred on the origin (for the burst confetti). */
function loosePetalPiece(palette: FlowerPalette, size: number, seed: number): Geo {
  const geo = new Geo(1);
  const m = new Matrix4().makeTranslation(-size * 0.5, 0, 0);
  addPetal(geo, m, m, { length: size, width: size * 0.85, cup: 0.35, rise: 0.05, reflex: 0.12, palette, streak: seed % 2 === 0 ? 0 : null });
  return geo;
}

/** A shiny brown seed, centred on the origin. */
function seedPiece(): Geo {
  const geo = new Geo(POD_MORPHS);
  const ball = new SphereGeometry(0.021, 6, 5);
  ball.scale(0.9, 0.78, 1.15);
  const pos = ball.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    _c.set(C.seed).lerp(_c2.set(C.seedLight), smoothstep(-0.005, 0.02, pos.getY(i)) * 0.7);
    colors.set([_c.r, _c.g, _c.b], i * 3);
  }
  ball.setAttribute("color", new BufferAttribute(colors, 3));
  geo.addMesh(ball, { glow: 0.05 });
  return geo;
}

// --- The rig: where every piece sits ------------------------------------------------------

const STEM_POINTS = [new Vector3(0, 0, 0), new Vector3(0.022, 0.25, 0.008), new Vector3(-0.014, 0.5, -0.004), new Vector3(0, 0.74, 0)];
const STEM_JOINTS = [0, 1 / 3, 2 / 3, 1];
const stemCurve = new CatmullRomCurve3(STEM_POINTS, false, "centripetal");

/** Leaves spiralling up the stem (az: around from +X towards +Z; pitch: from straight up). */
const LEAVES = [
  { t: 0.04, az: 2.6, len: 0.42, wid: 0.15, pitch: 1.3 },
  { t: 0.1, az: -0.7, len: 0.42, wid: 0.15, pitch: 1.25 },
  { t: 0.17, az: 1.0, len: 0.4, wid: 0.145, pitch: 1.2 },
  { t: 0.25, az: -2.3, len: 0.4, wid: 0.145, pitch: 1.12 },
  { t: 0.33, az: 0.15, len: 0.38, wid: 0.14, pitch: 1.05 },
  { t: 0.41, az: 2.15, len: 0.37, wid: 0.14, pitch: 1.0 },
  { t: 0.5, az: -1.45, len: 0.35, wid: 0.13, pitch: 0.95 },
  { t: 0.58, az: 3.05, len: 0.33, wid: 0.125, pitch: 0.9 },
  { t: 0.67, az: -0.45, len: 0.3, wid: 0.115, pitch: 0.95 },
  { t: 0.75, az: -2.1, len: 0.3, wid: 0.11, pitch: 0.85 },
] as const;
/** A ruff of young leaves behind the head. */
const CROWN = [
  { az: FACE_AZ + 1.75, len: 0.27, wid: 0.1, pitch: 1.0 },
  { az: FACE_AZ + 2.45, len: 0.3, wid: 0.105, pitch: 0.78 },
  { az: FACE_AZ + 3.15, len: 0.31, wid: 0.105, pitch: 0.66 },
  { az: FACE_AZ + 3.85, len: 0.3, wid: 0.105, pitch: 0.78 },
  { az: FACE_AZ + 4.55, len: 0.27, wid: 0.1, pitch: 1.0 },
] as const;
const FLOWERS = [
  { t: 0.5, az: 0.4, pitch: 0.95, radius: 0.12, palette: PALETTES.magenta, pedicel: 0.075 },
  { t: 0.36, az: 1.6, pitch: 1.0, radius: 0.115, palette: PALETTES.blush, pedicel: 0.075 },
  { t: 0.6, az: 2.45, pitch: 0.95, radius: 0.115, palette: PALETTES.rose, pedicel: 0.075 },
  { t: 0.3, az: -0.65, pitch: 1.05, radius: 0.11, palette: PALETTES.magenta, pedicel: 0.07 },
] as const;
/** The order flowers drop in as the plant is eaten (camera side last). */
const DROP_ORDER = [3, 2, 0] as const;
const PODS = [
  { t: 0.86, az: 0.35, pitch: 2.05, length: 0.22, radius: 0.088 },
  { t: 0.82, az: 1.8, pitch: 2.2, length: 0.21, radius: 0.085 },
  { t: 0.93, az: 2.8, pitch: 1.4, length: 0.22, radius: 0.086 },
  { t: 0.86, az: -1.2, pitch: 2.0, length: 0.2, radius: 0.082 },
  { t: 0.95, az: -2.45, pitch: 1.2, length: 0.2, radius: 0.08 },
] as const;
const HEAD_SEEDS = 8;
const SEEDS_PER_POD = 2;
const PETALS_PER_FLOWER = 2;

interface BoneSpec {
  readonly name: string;
  readonly parent: number;
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  readonly world: Matrix4;
}

interface Layout {
  readonly bones: BoneSpec[];
  readonly head: number;
  readonly leaves: number[];
  readonly flowers: number[];
  readonly pods: number[];
  readonly seeds: number[];
  readonly petals: number[];
}

function stemRadius(t: number): number {
  let node = 0;
  for (const l of LEAVES) node = Math.max(node, Math.exp(-(((t - l.t) / 0.028) ** 2)));
  return (0.064 - 0.02 * t) * (1 + 0.2 * node) * (1 + 0.25 * (1 - smoothstep(0, 0.06, t)));
}

function nodeness(t: number): number {
  let node = 0;
  for (const l of LEAVES) node = Math.max(node, Math.exp(-(((t - l.t) / 0.018) ** 2)));
  return node;
}

/** The stem joint a piece at curve position t hangs from. */
const jointFor = (t: number) => Math.min(3, Math.floor(t * 3 + 1e-6));

function buildLayout(): Layout {
  const bones: BoneSpec[] = [];
  const add = (name: string, parent: number, world: Matrix4): number => {
    const local = parent >= 0 ? new Matrix4().copy(bones[parent]!.world).invert().multiply(world) : world.clone();
    const position = new Vector3();
    const quaternion = new Quaternion();
    local.decompose(position, quaternion, new Vector3());
    bones.push({ name, parent, position, quaternion, world: world.clone() });
    return bones.length - 1;
  };
  STEM_JOINTS.forEach((t, i) => add(`stem-${i}`, i - 1, new Matrix4().makeTranslation(stemCurve.getPointAt(t))));
  const surface = (t: number, az: number, inset = 0.85) =>
    stemCurve.getPointAt(Math.min(1, t)).add(new Vector3(Math.cos(az), 0, Math.sin(az)).multiplyScalar(stemRadius(t) * inset));

  // The head sits on the stem tip, leaning back so its face looks up at the camera.
  const faceDir = new Vector3(Math.cos(FACE_AZ), 0, Math.sin(FACE_AZ));
  const tiltAxis = new Vector3().crossVectors(faceDir, Y).normalize();
  const head = add("head", 3, new Matrix4().compose(stemCurve.getPointAt(1).add(new Vector3(0, -0.01, 0)), new Quaternion().setFromAxisAngle(tiltAxis, HEAD_TILT), new Vector3(1, 1, 1)));

  const leaves: number[] = [];
  LEAVES.forEach((l, i) => {
    const q = alongX(dirFrom(l.az, l.pitch), (i % 2 ? -1 : 1) * 0.12);
    leaves.push(add(`leaf-${i}`, jointFor(l.t), new Matrix4().compose(surface(l.t, l.az), q, new Vector3(1, 1, 1))));
  });
  CROWN.forEach((l, i) => {
    const q = alongX(dirFrom(l.az, l.pitch), (i % 2 ? -1 : 1) * 0.18);
    const at = stemCurve.getPointAt(1).add(new Vector3(Math.cos(l.az), 0, Math.sin(l.az)).multiplyScalar(0.035)).add(new Vector3(0, -0.035, 0));
    leaves.push(add(`crown-${i}`, 3, new Matrix4().compose(at, q, new Vector3(1, 1, 1))));
  });
  const flowers = FLOWERS.map((f, i) => add(`flower-${i}`, jointFor(f.t), new Matrix4().compose(surface(f.t + 0.015, f.az, 0.7), alongY(dirFrom(f.az, f.pitch), i), new Vector3(1, 1, 1))));
  const pods = PODS.map((p, i) => add(`pod-${i}`, jointFor(p.t), new Matrix4().compose(surface(p.t, p.az, 0.7), alongY(dirFrom(p.az, p.pitch), i * 1.3), new Vector3(1, 1, 1))));

  // Loose seeds hide inside the pods and petals inside the flowers until the burst.
  const seeds: number[] = [];
  const seedRng = new Random(31);
  for (let i = 0; i < HEAD_SEEDS; i++) {
    const at = new Vector3(seedRng.range(-0.06, 0.06), HEAD.base + HEAD.length * seedRng.range(0.3, 0.7), seedRng.range(-0.06, 0.06));
    seeds.push(add(`seed-${seeds.length}`, head, new Matrix4().copy(bones[head]!.world).multiply(new Matrix4().makeTranslation(at))));
  }
  PODS.forEach((p, k) => {
    for (let i = 0; i < SEEDS_PER_POD; i++) {
      const at = new Vector3(0, 0.05 + p.length * (0.35 + 0.3 * i), 0);
      seeds.push(add(`seed-${seeds.length}`, pods[k]!, new Matrix4().copy(bones[pods[k]!]!.world).multiply(new Matrix4().makeTranslation(at))));
    }
  });
  const petals: number[] = [];
  FLOWERS.forEach((f, k) => {
    for (let i = 0; i < PETALS_PER_FLOWER; i++) {
      const local = new Matrix4().compose(new Vector3(0, f.pedicel, 0), new Quaternion().setFromEuler(new Euler(0.4 * i, 1.7 * i + k, 0.3)), new Vector3(1, 1, 1));
      petals.push(add(`petal-${petals.length}`, flowers[k]!, new Matrix4().copy(bones[flowers[k]!]!.world).multiply(local)));
    }
  });
  return { bones, head, leaves, flowers, pods, seeds, petals };
}

// --- Shared assets --------------------------------------------------------------------------

interface SharedAssets {
  layout: Layout;
  foliage: BufferGeometry;
  flowers: BufferGeometry;
  pods: BufferGeometry;
  soil: BufferGeometry;
  eyes: CartoonEyes;
  materials: { foliage: GlowingCartoonMaterial; flowers: GlowingCartoonMaterial; soil: MeshToonMaterial };
}

let shared: SharedAssets | null = null;

/** Material recipes; a plant makes its own copies when it needs to change colour alone. */
const MATERIALS = {
  foliage: (): GlowingCartoonMaterial => {
    const m = glowingCartoon({ rim: 0.28, doubleSided: true });
    m.emissive.set(C.juice);
    m.emissiveIntensity = 0.26;
    return m;
  },
  flowers: (): GlowingCartoonMaterial => {
    const m = glowingCartoon({ rim: 0.3, doubleSided: true });
    m.emissive.set(0xff8cc0);
    m.emissiveIntensity = 0.3;
    return m;
  },
  pods: (): GlowingCartoonMaterial => {
    const m = glowingCartoon({ rim: 0.36 });
    m.emissive.copy(JUICE);
    m.emissiveIntensity = 0.2;
    return m;
  },
  soil: () => cartoon({ vertexColors: true, rim: 0.1 }),
};

const worldOf = (layout: Layout, bone: number) => layout.bones[bone]!.world;

function buildFoliage(layout: Layout): BufferGeometry {
  const geo = new Geo(1);
  // The juicy stem: pale and see-through green, rosy-red at the nodes and the foot.
  const start = tube(
    geo,
    stemCurve,
    34,
    10,
    stemRadius,
    (u, angle, out) => {
      const node = nodeness(u);
      out.set(C.stemBase).lerp(_c.set(C.stemTip), smoothstep(0, 1, u));
      out.lerp(_c.set(C.stemStripe), smoothstep(0.55, 0.95, Math.cos(angle * 3)) * 0.35);
      out.lerp(_c.set(C.stemBlush), (1 - smoothstep(0, 0.1, u)) * 0.6);
      out.lerp(_c.set(C.node), node * 0.75);
      return { c: out, glow: 0.65 - 0.5 * node };
    },
  );
  const rings = 35;
  for (let i = 0; i < rings; i++) {
    const u = i / 34;
    const k = Math.min(2, Math.floor(u * 3));
    const w = Math.min(1, Math.max(0, u * 3 - k));
    for (let j = 0; j <= 10; j++) geo.setSkin(start + i * 11 + j, k, k + 1, w);
  }
  LEAVES.forEach((l, i) => geo.append(leafPiece({ length: l.len, width: l.wid, arch: 0.2, droop: 0.36, seed: i + 1 }), worldOf(layout, layout.leaves[i]!), layout.leaves[i]!));
  CROWN.forEach((l, i) => {
    const bone = layout.leaves[LEAVES.length + i]!;
    geo.append(leafPiece({ length: l.len, width: l.wid, arch: 0.18, droop: 0.38, seed: 20 + i }), worldOf(layout, bone), bone);
  });
  return geo.build();
}

function buildFlowers(layout: Layout): BufferGeometry {
  const geo = new Geo(1);
  FLOWERS.forEach((f, i) => geo.append(flowerPiece({ radius: f.radius, palette: f.palette, pedicel: f.pedicel, seed: 50 + i }), worldOf(layout, layout.flowers[i]!), layout.flowers[i]!));
  layout.petals.forEach((bone, i) => {
    const palette = FLOWERS[Math.floor(i / PETALS_PER_FLOWER)]!.palette;
    geo.append(loosePetalPiece(palette, 0.085, i), worldOf(layout, bone), bone);
  });
  return geo.build();
}

function buildPods(layout: Layout, eyes: CartoonEyes, eyeFrame: Matrix4): BufferGeometry {
  const geo = new Geo(POD_MORPHS);
  geo.append(
    podPiece({ shape: HEAD, rows: 28, cols: 8, innerRows: 12, innerCols: 4, hairs: 56, seeds: 6, seed: 7, face: { eyes, eyeFrame } }),
    worldOf(layout, layout.head),
    layout.head,
  );
  PODS.forEach((p, i) => {
    const piece = podPiece({ shape: { length: p.length, radius: p.radius, base: 0.05, az: i * 0.7, plump: 0.5 }, rows: 12, cols: 4, innerRows: 6, innerCols: 2, hairs: 34, seeds: 3, seed: 70 + i });
    geo.append(piece, worldOf(layout, layout.pods[i]!), layout.pods[i]!);
  });
  const seed = seedPiece();
  layout.seeds.forEach((bone) => geo.append(seed, worldOf(layout, bone), bone));
  return geo.build();
}

function assets(): SharedAssets {
  if (shared) return shared;
  const layout = buildLayout();
  const { centers, faceAngle } = eyeCenters();
  const eyes = new CartoonEyes({ centers, radius: EYE_RADIUS, faceAngle, lid: C.lid, lash: C.lash, iris: C.iris }, cartoon({ vertexColors: true }));
  const eyeFrame = new Matrix4().makeRotationY(-FACE_AZ);
  shared = {
    layout,
    foliage: buildFoliage(layout),
    flowers: buildFlowers(layout),
    pods: buildPods(layout, eyes, eyeFrame),
    soil: soilMoundGeometry({ seed: 61 }),
    eyes,
    materials: { foliage: MATERIALS.foliage(), flowers: MATERIALS.flowers(), soil: MATERIALS.soil() },
  };
  return shared;
}

let glowTexture: DataTexture | null = null;

/** A soft round glow, brightest in the middle (for the fuse glow and the burst flash). */
function flashMap(size = 32): DataTexture {
  if (glowTexture) return glowTexture;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.min(1, Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2);
      const v = Math.round(Math.pow(1 - d, 1.8) * 255);
      data.set([v, v, v, v], (y * size + x) * 4);
    }
  }
  glowTexture = new DataTexture(data, size, size, RGBAFormat);
  glowTexture.magFilter = LinearFilter;
  glowTexture.minFilter = LinearFilter;
  glowTexture.needsUpdate = true;
  return glowTexture;
}

// --- Model ---------------------------------------------------------------------------------

/** Glances, in model space: the player, the lane, the sky, its own pods, along the row. */
const LOOKS: readonly Vector3[] = [
  new Vector3(0.35, 0.55, 1),
  new Vector3(1, 0.1, 0.2),
  new Vector3(0.4, 1, 0.5),
  new Vector3(0.2, -0.6, 0.8),
  new Vector3(0.9, 0.3, -0.4),
];
const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.9, happy: 0.4, focused: 1, surprised: 1, hurt: 0.1 };
const MOOD_GRIN: Record<PlantMood, number> = { idle: 0.2, happy: 0.85, focused: 1, surprised: 0.55, hurt: 0 };
/** Roughly where the eyes are in model space (for gazing at a threat). */
const EYES_AT = new Vector3(0.08, 1.04, 0.16);
/** Centre of the pod cluster, where the burst comes from. */
const BURST_AT = new Vector3(0.0, 0.86, 0.02);
const GROW_SECONDS = 1.35;
const GRAVITY = 7.5;
const _q = new Quaternion();
const _q2 = new Quaternion();
const _euler = new Euler();
const _look = new Vector3();
const _v = new Vector3();

type PieceKind = "leaf" | "flower" | "pod" | "head" | "seed" | "petal";

interface Flight {
  p0: Vector3;
  q0: Quaternion;
  s0: Vector3;
  velocity: Vector3;
  axis: Vector3;
  spin: number;
  /** Fraction of the burst after which the piece shrinks away. */
  fade: number;
  /** Air drag (petals flutter down). */
  drag: number;
}

interface Piece {
  readonly kind: PieceKind;
  readonly bone: Bone;
  readonly parent: Bone;
  readonly restP: Vector3;
  readonly restQ: Quaternion;
  readonly phase: number;
  readonly index: number;
  flight: Flight | null;
}

/** A dropped flower: falls to the soil, lies there a moment, then fades. */
interface Drop {
  t: number;
  p0: Vector3;
  q0: Quaternion;
  side: Vector3;
}

export class BurstBalsamModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly foliage: SkinnedMesh;
  private readonly flowersMesh: SkinnedMesh;
  private readonly podsMesh: SkinnedMesh;
  private readonly skeleton: Skeleton;
  private readonly stemBones: Bone[];
  private readonly pieces: Piece[];
  private readonly head: Piece;
  private readonly leaves: Piece[];
  private readonly flowers: Piece[];
  private readonly pods: Piece[];
  private readonly seeds: Piece[];
  private readonly petals: Piece[];
  private readonly eyeFrame = new Group();
  private readonly eyes: CartoonEyes;
  private readonly halo: Sprite;
  private readonly haloMaterial: SpriteMaterial;
  private readonly podMaterial: GlowingCartoonMaterial;
  private readonly lidMaterial: MeshToonMaterial;
  private foliageOwn: GlowingCartoonMaterial | null = null;
  private flowersOwn: GlowingCartoonMaterial | null = null;
  private soilOwn: MeshToonMaterial | null = null;
  private readonly toEyes: Quaternion;
  private readonly podSprings: { x: Spring; z: Spring }[];
  private readonly headSpring = { x: new Spring(90, 7), z: new Spring(90, 7) };
  private readonly drops: (Drop | null)[];
  private readonly rng: Random;
  private nextLook = 1.5;
  private nextGiggle = 3 + Math.random() * 4;
  private giggleT = -1;
  private nextTwitch = 0.8;
  private eyesAwake = true;
  private hurtFlash = 0;
  private puffLevel = 0;
  private grinLevel = 0.2;
  /** Current pod glow, for tests and effects (0 dull → ~1.5 about to burst). */
  glow = 0;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.deathDuration = 1.5;
    this.fuseDuration = 0.9;
    this.burstDuration = 0.7;
    const a = assets();
    this.root.name = "burst-balsam";
    this.rng = new Random(1234 + variant * 977);

    this.podMaterial = MATERIALS.pods();
    this.lidMaterial = cartoon({ vertexColors: true, rim: 0.3 });
    this.haloMaterial = new SpriteMaterial({
      map: flashMap(),
      color: 0xff8a3a,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    // One skeleton for every piece; three skinned meshes share it.
    const bones = a.layout.bones.map((spec) => {
      const bone = new Bone();
      bone.name = spec.name;
      bone.position.copy(spec.position);
      bone.quaternion.copy(spec.quaternion);
      return bone;
    });
    a.layout.bones.forEach((spec, i) => {
      if (spec.parent >= 0) bones[spec.parent]!.add(bones[i]!);
    });
    this.stemBones = bones.slice(0, 4);
    this.stemBones[0]!.name = "stem";

    this.foliage = new SkinnedMesh(a.foliage, a.materials.foliage);
    this.foliage.name = "foliage";
    this.flowersMesh = new SkinnedMesh(a.flowers, a.materials.flowers);
    this.flowersMesh.name = "flowers";
    this.podsMesh = new SkinnedMesh(a.pods, this.podMaterial);
    this.podsMesh.name = "pods";
    this.foliage.add(bones[0]!);
    this.content.add(this.soil, this.foliage, this.flowersMesh, this.podsMesh);
    this.content.updateMatrixWorld(true);
    this.skeleton = new Skeleton(bones);
    for (const mesh of [this.foliage, this.flowersMesh, this.podsMesh]) {
      mesh.bind(this.skeleton, new Matrix4());
      // Pieces fly far from the bind pose; skip culling rather than track bounds.
      mesh.frustumCulled = false;
      mesh.castShadow = mesh !== this.flowersMesh;
      mesh.receiveShadow = true;
    }

    const piece = (kind: PieceKind, i: number, index: number): Piece => {
      const bone = bones[i]!;
      return {
        kind,
        bone,
        parent: bone.parent as Bone,
        restP: bone.position.clone(),
        restQ: bone.quaternion.clone(),
        phase: this.rng.range(0, Math.PI * 2),
        index,
        flight: null,
      };
    };
    this.head = piece("head", a.layout.head, 0);
    this.leaves = a.layout.leaves.map((b, i) => piece("leaf", b, i));
    this.flowers = a.layout.flowers.map((b, i) => piece("flower", b, i));
    this.pods = a.layout.pods.map((b, i) => piece("pod", b, i));
    this.seeds = a.layout.seeds.map((b, i) => piece("seed", b, i));
    this.petals = a.layout.petals.map((b, i) => piece("petal", b, i));
    this.pieces = [this.head, ...this.leaves, ...this.flowers, ...this.pods, ...this.seeds, ...this.petals];
    this.podSprings = this.pods.map(() => ({ x: new Spring(70, 4.5), z: new Spring(70, 4.5) }));
    this.drops = this.flowers.map(() => null);

    // The face rides on the head bone.
    this.eyes = CartoonEyes.from(a.eyes, this.lidMaterial);
    this.eyeFrame.name = "eyes";
    this.eyeFrame.rotation.y = -FACE_AZ;
    this.eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);
    this.head.bone.add(this.eyeFrame);
    this.toEyes = new Quaternion().setFromRotationMatrix(worldOf(a.layout, a.layout.head)).multiply(_q.setFromAxisAngle(Y, -FACE_AZ)).invert();

    // Bites land on the front of the leafy middle; the burst comes from the pod cluster.
    const bite = new Object3D();
    bite.name = "bite-point";
    bite.position.set(0.42, 0.46, 0.02).sub(stemCurve.getPointAt(1 / 3));
    this.stemBones[1]!.add(bite);
    this.muzzleMarker = bite;
    const burst = new Object3D();
    burst.name = "burst-point";
    burst.position.copy(BURST_AT);
    this.content.add(burst);
    this.burstMarker = burst;

    this.halo = new Sprite(this.haloMaterial);
    this.halo.name = "glow";
    this.halo.position.copy(BURST_AT).add(new Vector3(0, 0.08, 0));
    this.halo.renderOrder = 6;
    this.halo.visible = false;
    this.content.add(this.halo);

    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  lookAt(direction: Vector3): void {
    this.eyes.lookAt(_look.copy(direction).applyQuaternion(this.toEyes));
  }

  override get isAnimating(): boolean {
    return super.isAnimating || this.drops.some((d) => d !== null && d.t < 2.4);
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterials();
    // A flower drops off for each quarter of health lost.
    const lost = this.health <= 0.25 ? 3 : this.health <= 0.5 ? 2 : this.health <= 0.75 ? 1 : 0;
    DROP_ORDER.forEach((k, i) => {
      const flower = this.flowers[k]!;
      if (i < lost && !this.drops[k] && !this.dying && !this.spent) {
        this.root.updateMatrixWorld(true);
        this.foliage.attach(flower.bone);
        const out = flower.bone.position.clone().setY(0);
        this.drops[k] = { t: 0, p0: flower.bone.position.clone(), q0: flower.bone.quaternion.clone(), side: out.lengthSq() > 1e-6 ? out.normalize() : new Vector3(1, 0, 0) };
      } else if (i >= lost && this.drops[k] && !this.spent) {
        flower.parent.add(flower.bone);
        this.drops[k] = null;
      }
    });
  }

  protected override onPoke(): void {
    // A poke tickles: it bursts into giggles.
    this.eyes.blink();
    this.lookAt(LOOKS[0]!);
    this.nextLook = 1.6;
    this.giggleT = 0;
    this.kickPods(3);
  }

  protected override onAlert(): void {
    // Ooh, a zombie! A double take and an excited hop.
    this.eyes.blink(true);
    this.headSpring.x.impulse(-2.2);
    this.kickPods(2.5);
    this.giggleT = -1;
  }

  protected override onHurt(): void {
    this.ownMaterials();
    this.hurtFlash = 1;
    this.eyes.blink();
    this.headSpring.z.impulse(2.8);
    this.headSpring.x.impulse((this.rng.next() - 0.5) * 2);
    this.kickPods(3.5);
    this.giggleT = -1;
  }

  protected override onIgnite(): void {
    this.ownMaterials();
    this.giggleT = -1;
    this.eyes.blink();
    this.headSpring.z.impulse(-2);
    this.kickPods(4);
  }

  protected override onDetonate(): void {
    this.ownMaterials();
    this.soilOwn ??= MATERIALS.soil();
    this.soil.material = this.soilOwn;
    this.eyes.autoBlink = false;
    this.root.updateMatrixWorld(true);
    const centre = BURST_AT;
    const rng = new Random(Math.floor(this.rng.next() * 1e9));
    for (const piece of this.pieces) {
      const hidden = piece.kind === "seed" || piece.kind === "petal";
      this.foliage.attach(piece.bone);
      const p0 = piece.bone.position.clone();
      const out = p0.clone().sub(centre);
      if (piece.kind === "seed" || piece.kind === "petal") out.add(new Vector3(rng.range(-1, 1), rng.range(-0.3, 1), rng.range(-1, 1)).multiplyScalar(0.1));
      if (out.lengthSq() < 1e-6) out.set(rng.range(-1, 1), 0.5, rng.range(-1, 1));
      const dir = out.normalize().add(new Vector3(0, 0.9, 0)).add(new Vector3(rng.range(-0.35, 0.35), rng.range(-0.1, 0.35), rng.range(-0.35, 0.35))).normalize();
      const speed = {
        head: 1.6,
        leaf: rng.range(2.6, 3.8),
        flower: rng.range(2.8, 3.8),
        pod: rng.range(3.2, 4.4),
        seed: rng.range(4.6, 6.8),
        petal: rng.range(2.2, 3.2),
      }[piece.kind];
      const spin = { head: 4, leaf: rng.range(9, 15), flower: rng.range(8, 13), pod: rng.range(10, 16), seed: rng.range(14, 24), petal: rng.range(6, 11) }[piece.kind];
      const s0 = hidden ? new Vector3(1, 1, 1) : piece.bone.scale.clone();
      piece.flight = {
        p0,
        q0: piece.bone.quaternion.clone(),
        s0,
        velocity: piece.kind === "head" ? new Vector3(0.25, 2.0, 0.15) : dir.multiplyScalar(speed),
        axis: new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(),
        spin: spin * (rng.chance(0.5) ? 1 : -1),
        fade: piece.kind === "seed" ? rng.range(0.45, 0.6) : piece.kind === "head" ? 0.3 : rng.range(0.32, 0.5),
        drag: piece.kind === "petal" ? 3.5 : piece.kind === "leaf" ? 1.2 : 0.3,
      };
    }
  }

  protected override onDie(): void {
    this.ownMaterials();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
    this.giggleT = -1;
    this.headSpring.z.impulse(2);
  }

  /** A still pose: springs, giggles and expressions snap to rest; flowers already dropped are gone. */
  override settle(): void {
    for (const s of this.podSprings) {
      s.x.value = s.x.velocity = s.z.value = s.z.velocity = 0;
    }
    this.headSpring.x.value = this.headSpring.x.velocity = this.headSpring.z.value = this.headSpring.z.velocity = 0;
    this.giggleT = -1;
    this.hurtFlash = 0;
    this.drops.forEach((d) => {
      if (d) d.t = Math.max(d.t, 3);
    });
    super.settle();
  }

  protected override onSettle(): void {
    // pose() has already set the lids for the current mood; snap to them.
    this.eyes.settle();
  }

  private kickPods(strength: number): void {
    this.podSprings.forEach((s, i) => {
      s.x.impulse((i % 2 ? 1 : -1) * strength * (0.6 + 0.4 * Math.sin(i * 2.3)));
      s.z.impulse((i % 3 ? -1 : 1) * strength * 0.8);
    });
  }

  private ownMaterials(): void {
    if (this.foliageOwn) return;
    this.foliageOwn = MATERIALS.foliage();
    this.flowersOwn = MATERIALS.flowers();
    this.foliage.material = this.foliageOwn;
    this.flowersMesh.material = this.flowersOwn;
  }

  private setPiece(piece: Piece, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx): void {
    piece.bone.position.copy(piece.restP);
    piece.bone.quaternion.copy(piece.restQ).multiply(_q.setFromEuler(_euler.set(rx, ry, rz)));
    piece.bone.scale.set(Math.max(1e-4, sx), Math.max(1e-4, sy), Math.max(1e-4, sz));
  }

  protected pose(f: PlantFrame): void {
    if (f.burst >= 0) {
      this.poseBurst(f);
      return;
    }
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;
    const dt = f.dt;
    const d = f.death;
    const fz = f.fuse;
    const threat = this.threat;

    // Defeat: a shocked shudder, a deflating flop, then it sinks into the soil.
    const shock = d > 0 ? 1 - window01(d, 0.08, 0.2) : 0;
    const collapse = easeInOutSine(window01(d, 0.12, 0.5));
    const sink = Math.pow(window01(d, 0.6, 0.4), 2);
    const shudder = d > 0 ? Math.sin(t * 55) * 0.05 * shock : 0;
    const wilt = Math.max(f.wilt, collapse);

    // The fuse: swelling, trembling faster and faster, squashing down like a coiled spring.
    const lit = fz > 0;
    const swell = lit ? Math.pow(fz, 1.35) : 0;
    const coil = lit ? easeOutCubic(window01(fz, 0.08, 0.7)) : 0;
    const tremAmp = lit ? 0.012 + 0.07 * fz * fz : 0;
    const tremble = (phase: number) => tremAmp * Math.sin(t * (30 + 34 * fz) + phase);

    // Planting: soil heaps up, the stem springs up, leaves unfurl, the head pops on, pods bob, flowers pop open.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const stemT = growing ? easeOutBack(window01(g, 0.1, 0.42), 1.9) : 1;
    const headT = growing ? easeOutElastic(window01(g, 0.42, 0.6), 1) : 1;

    const awake = (!growing || g > 1.0) && d < 0.55;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && d === 0;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[0]!);
        this.nextLook = 1.8;
      }
    }

    // Giggles and fidgets: it can barely keep still.
    const playful = m > 0 && d === 0 && !growing && !lit && f.wilt < 0.5;
    if (dt > 0 && playful && !threat) {
      this.nextGiggle -= dt;
      if (this.nextGiggle <= 0 && this.giggleT < 0) {
        this.giggleT = 0;
        this.nextGiggle = 4.5 + Math.random() * 5;
      }
    }
    if (dt > 0 && playful) {
      this.nextTwitch -= dt;
      if (this.nextTwitch <= 0) {
        this.nextTwitch = 0.7 + Math.random() * 1.6;
        this.headSpring.x.impulse((Math.random() - 0.5) * 1.6);
        this.headSpring.z.impulse((Math.random() - 0.5) * 1.2);
        const pod = this.podSprings[Math.floor(Math.random() * this.podSprings.length)]!;
        pod.x.impulse((Math.random() - 0.5) * 4);
        pod.z.impulse((Math.random() - 0.5) * 4);
      }
    }
    let giggle = 0;
    if (this.giggleT >= 0) {
      if (dt > 0) this.giggleT += dt;
      giggle = Math.sin(Math.PI * Math.min(1, this.giggleT / 1.1));
      if (this.giggleT >= 1.1 || lit || d > 0) this.giggleT = -1;
    }
    const shake = giggle * Math.sin(t * 36);

    // Springs.
    const hx = dt > 0 ? this.headSpring.x.update(dt) : this.headSpring.x.value;
    const hz = dt > 0 ? this.headSpring.z.update(dt) : this.headSpring.z.value;
    const podSwing = this.podSprings.map((s, i) => {
      const jig = threat ? Math.sin(t * 26 + i * 1.7) * 0.05 : 0;
      return {
        x: (dt > 0 ? s.x.update(dt, jig) : s.x.value) * 0.08,
        z: (dt > 0 ? s.z.update(dt, -jig) : s.z.value) * 0.08,
      };
    });

    // Stem: a fizzy bounce, idle sway, an eager lean towards a zombie, flinches, wilting and the final flop.
    const bounce = Math.sin(t * (threat ? 9 : 5.2)) * m * (threat ? 0.022 : 0.014) * (1 - f.wilt);
    const sway = (phase: number, amp: number) => Math.sin(t * 1.25 - phase) * amp * m;
    const lean = threat ? -0.05 : 0;
    const back = f.flinch * 0.13;
    const sb = this.stemBones;
    const stemS = Math.max(1e-3, stemT);
    sb[0]!.position.copy(stemCurve.getPointAt(0));
    sb[0]!.scale.set(
      stemS * (1 + 0.12 * coil - bounce * 0.5 + f.squash * 0.04),
      stemS * (1 - 0.22 * coil + bounce - 0.06 * f.wilt - f.squash * 0.06),
      stemS * (1 + 0.12 * coil - bounce * 0.5 + f.squash * 0.04),
    );
    const zs = [0, 0.03, 0.04, 0.045];
    const xs = [0, 0.025, 0.03, 0.035];
    for (let k = 1; k < 4; k++) {
      const bone = sb[k]!;
      bone.rotation.z =
        sway(k * 0.6, zs[k]!) + f.wobble * (0.06 + 0.03 * k) + lean * (0.4 + 0.2 * k) + back * (0.5 + 0.3 * k) + 0.05 * f.wilt + 0.3 * collapse + shudder + tremble(k * 1.3) + shake * 0.025;
      bone.rotation.x = Math.sin(t * 0.85 - k * 0.7) * xs[k]! * m + f.wobble * 0.05 + 0.12 * f.wilt + 0.4 * collapse + tremble(k * 2.1 + 1) + shake * 0.02;
    }

    // Head: breathing, bobbing, giggling, swelling with the fuse, deflating on defeat.
    const breath = Math.sin(t * 2.3) * m * (1 - 0.5 * f.wilt);
    const pop = Math.max(1e-3, headT);
    const squash = f.squash * 0.07;
    const giggleBob = giggle * Math.abs(Math.sin(t * 18)) * 0.06;
    const inflateXZ = 1 + 0.55 * swell;
    const inflateY = 1 + 0.3 * swell;
    const deflate = 1 - 0.35 * collapse;
    this.setPiece(
      this.head,
      hx * 0.09 + shake * 0.07 + tremble(5) * 1.6 + shudder + 0.12 * f.wilt + 0.35 * collapse,
      Math.sin(t * 0.7) * 0.06 * m + f.flinch * 0.2 + shake * 0.05,
      hz * 0.1 + Math.sin(t * 1.1) * 0.04 * m + back * 0.6 + tremble(7) * 1.6 + 0.1 * f.wilt + 0.25 * collapse,
      pop * deflate * inflateXZ * (1 + 0.015 * breath + squash + giggleBob * 0.4),
      pop * (1 - 0.25 * collapse) * inflateY * (1 - 0.012 * breath - squash + giggleBob),
      pop * deflate * inflateXZ * (1 + 0.015 * breath + squash + giggleBob * 0.4),
    );

    // Leaves: unfurl bottom-up, flutter, lift in anticipation, droop as it wilts.
    this.leaves.forEach((leaf, i) => {
      const crown = i >= LEAVES.length;
      const order = crown ? LEAVES.length + (i - LEAVES.length) * 0.4 : i;
      const leafT = growing ? easeOutBack(window01(g, 0.2 + 0.05 * order, 0.42), 2.2) : 1;
      const furl = (1 - clamp01(leafT)) * 1.1;
      const flutter = Math.sin(t * 2.1 + leaf.phase) * 0.05 * m + (crown ? shake * 0.12 : shake * 0.04);
      const droop = -0.32 * f.wilt - 0.55 * collapse;
      const lift = 0.3 * coil;
      this.setPiece(leaf, flutter * 0.8 + tremble(leaf.phase) * 2, 0, furl + flutter + droop + lift + tremble(leaf.phase + 2) * 2.5 + f.flinch * 0.08, Math.max(1e-3, leafT));
    });

    // Flowers: pop open in turn, nod, tremble; dropped ones fall away.
    this.flowers.forEach((flower, i) => {
      const drop = this.drops[i];
      if (drop) {
        this.poseDrop(flower, drop, dt);
        return;
      }
      const flowerT = growing ? easeOutElastic(window01(g, 0.62 + 0.08 * i, 0.5), 1) : 1;
      const nod = Math.sin(t * 1.7 + flower.phase) * 0.06 * m;
      const s = Math.max(1e-3, flowerT) * (1 + 0.03 * Math.sin(t * 3.1 + flower.phase) * m) * (1 - 0.3 * collapse);
      this.setPiece(flower, nod + tremble(flower.phase) * 2 + 0.25 * f.wilt, 0, nod * 0.7 + tremble(flower.phase + 1) * 2 + shake * 0.05 - 0.4 * collapse, s);
    });

    // Pods: bob into place, jiggle on their springs, swell up hugely while the fuse burns.
    this.pods.forEach((pod, i) => {
      const podT = growing ? easeOutElastic(window01(g, 0.5 + 0.07 * i, 0.55), 0.9) : 1;
      const sp = podSwing[i]!;
      const jiggle = Math.sin(t * 3.3 + pod.phase) * 0.05 * m;
      const inflate = 1 + 0.95 * swell;
      const s = Math.max(1e-3, podT) * (1 - 0.45 * collapse);
      this.setPiece(
        pod,
        sp.x + jiggle + tremble(pod.phase) * 2.5 + shake * 0.15 * Math.sin(i * 2) + 0.2 * f.wilt,
        0,
        sp.z + jiggle * 0.6 + tremble(pod.phase + 1.5) * 2.5 + 0.3 * collapse,
        s * inflate,
        s * (1 + 0.5 * swell),
        s * inflate,
      );
    });
    for (const p of [...this.seeds, ...this.petals]) this.setPiece(p, 0, 0, 0, 1e-4);

    // Morphs: valves closed; cheeks and grin from mood and fuse; leaves and petals wilt.
    const podInf = this.podsMesh.morphTargetInfluences!;
    const mood = f.mood;
    let grinTarget = MOOD_GRIN[mood] + 0.6 * giggle;
    if (threat) grinTarget = 1;
    let puffTarget = mood === "hurt" ? 0.35 : 0;
    if (lit) {
      grinTarget = fz < 0.12 ? 0.6 : 0;
      puffTarget = smoothstep(0.08, 0.3, fz);
    }
    if (d > 0) {
      grinTarget = 0;
      puffTarget = 0.3 * shock;
    }
    grinTarget *= 1 - 0.7 * f.wilt;
    this.puffLevel = dt > 0 ? this.puffLevel + (puffTarget - this.puffLevel) * (1 - Math.exp(-18 * dt)) : puffTarget;
    this.grinLevel = dt > 0 ? this.grinLevel + (grinTarget - this.grinLevel) * (1 - Math.exp(-12 * dt)) : grinTarget;
    podInf[M_HALF] = 0;
    podInf[M_FULL] = 0;
    podInf[M_PUFF] = this.puffLevel;
    podInf[M_GRIN] = Math.max(0, this.grinLevel - this.puffLevel);
    this.foliage.morphTargetInfluences![M_WILT] = Math.min(1, wilt);
    this.flowersMesh.morphTargetInfluences![M_WILT] = Math.min(1, wilt * 0.9);

    // Sinking away at the end of the defeat animation.
    this.content.position.y = -0.55 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.65 * sink));
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));
    this.soil.position.y = 0;
    this.soil.visible = this.foliage.visible = this.flowersMesh.visible = this.podsMesh.visible = true;

    // Colour: ripening and glowing hot while the fuse burns; fading to straw as it wilts; a pale flash when bitten.
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 6);
    const flash = this.hurtFlash * this.hurtFlash * 0.35;
    const pulse = lit ? 0.5 + 0.5 * Math.sin(fz * fz * 46) : 0;
    const glow = lit ? 0.2 + 0.5 * swell + 0.3 * pulse * fz : 0.2 + 0.03 * Math.sin(t * 2.3) * m;
    this.glow = glow * (1 - 0.6 * wilt);
    this.podMaterial.color.copy(WHITE).lerp(RIPE, 0.9 * smoothstep(0, 0.85, fz)).lerp(WILT.pods, wilt * 0.8);
    this.podMaterial.emissive.copy(JUICE).lerp(HOT, smoothstep(0, 0.6, fz));
    this.podMaterial.emissiveIntensity = this.glow + flash;
    this.lidMaterial.color.copy(this.podMaterial.color);
    this.lidMaterial.emissive.copy(this.podMaterial.emissive).multiplyScalar(0.35 * this.glow + flash);
    if (this.foliageOwn && this.flowersOwn) {
      this.foliageOwn.color.copy(WHITE).lerp(WILT.foliage, wilt);
      this.foliageOwn.emissive.copy(JUICE).lerp(WILT.glow, wilt);
      this.foliageOwn.emissiveIntensity = 0.32 + 0.6 * wilt + flash;
      this.flowersOwn.color.copy(WHITE).lerp(WILT.flowers, wilt);
      this.flowersOwn.emissiveIntensity = 0.3 * (1 - 0.6 * wilt) + flash;
    }
    this.halo.visible = lit;
    if (lit) {
      this.haloMaterial.opacity = Math.min(0.4, 0.05 + 0.25 * swell + 0.1 * pulse * fz);
      this.halo.scale.setScalar(0.9 + 1.1 * swell + 0.12 * pulse);
    }

    // Eyes: mood sets the lids; squeezed shut while holding its breath; tired when wilting.
    this.eyeFrame.scale.setScalar(1);
    const tired = 1 - 0.35 * f.wilt;
    const deathLids = d > 0 ? (1 - collapse) * (1 + shock * 0.15) : 1;
    let openness = MOOD_OPENNESS[mood] * (mood === "surprised" || mood === "focused" ? 1 : tired);
    if (threat) openness = 1;
    if (giggle > 0.2) openness = Math.min(openness, 0.32);
    if (lit) openness = fz < 0.14 ? 1 : 0.06 + 0.1 * (1 - smoothstep(0.14, 0.32, fz));
    this.eyes.baseOpenness = awake ? Math.min(1, openness * deathLids) : 0;
    if (awake && threat && d === 0) {
      this.lookAt(_look.copy(threat).sub(EYES_AT));
      this.nextLook = 0.8;
    } else if (awake && m > 0 && d === 0 && dt > 0) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        const look = LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
        this.lookAt(_look.copy(look).add(_v.set(0, -0.7 * f.wilt, 0)));
        this.nextLook = 1.6 + Math.random() * 3;
      }
    }
    this.eyes.update(dt, Math.max(m, threat ? 1 : 0));
    // The glossy lenses sit proud of the eyeball, so tuck them away while the lids are shut.
    this.eyes.pupils.visible = this.eyes.currentOpenness > 0.15;
  }

  /** A dropped flower tumbles down to the soil, lies there a moment, then shrinks away. */
  private poseDrop(flower: Piece, drop: Drop, dt: number): void {
    drop.t += dt;
    const fall = easeInOutSine(window01(drop.t, 0, 0.6));
    const bone = flower.bone;
    bone.position.copy(drop.p0).addScaledVector(drop.side, 0.14 * fall);
    bone.position.y = drop.p0.y + (0.05 - drop.p0.y) * fall * fall + Math.sin(fall * Math.PI) * 0.05;
    bone.quaternion.copy(drop.q0).multiply(_q.setFromEuler(_euler.set(1.6 * fall, 0.6 * Math.sin(drop.t * 9) * (1 - fall), 0.9 * fall)));
    const s = 1 - window01(drop.t, 1.6, 0.6);
    bone.scale.setScalar(Math.max(1e-4, s));
  }

  /** The burst: pods split and coil, every piece flies off spinning, the stem collapses, the mound scorches. */
  private poseBurst(f: PlantFrame): void {
    const b = f.burst;
    const D = this.burstDuration;
    const end = b >= D - 1e-6;
    this.soil.visible = this.foliage.visible = this.flowersMesh.visible = this.podsMesh.visible = !end;
    this.halo.visible = !end;
    this.content.position.y = 0;
    this.content.scale.setScalar(1);
    if (end) return;

    for (const piece of this.pieces) {
      const fl = piece.flight;
      if (!fl) continue;
      const bone = piece.bone;
      const k = fl.drag;
      const travel = k > 0 ? (1 - Math.exp(-k * b)) / k : b;
      bone.position.copy(fl.p0).addScaledVector(fl.velocity, travel);
      bone.position.y -= 0.5 * GRAVITY * b * b * (piece.kind === "petal" ? 0.25 : 1);
      if (piece.kind === "petal") bone.position.x += Math.sin(b * 14 + piece.phase) * 0.04 * b;
      bone.position.y = Math.max(0.02, bone.position.y);
      bone.quaternion.copy(_q2.setFromAxisAngle(fl.axis, fl.spin * b)).multiply(fl.q0);
      const popUp = 1 + 0.3 * Math.sin(Math.PI * Math.min(1, b / 0.12));
      const shrink = 1 - Math.pow(window01(b / D, fl.fade, 0.97 - fl.fade), 1.6);
      const extra = piece.kind === "pod" || piece.kind === "head" ? 1.12 : 1;
      bone.scale.copy(fl.s0).multiplyScalar(Math.max(1e-4, popUp * shrink * extra));
    }

    // The valves split and curl back like springs; the face pops away.
    const curl = easeOutCubic(window01(b, 0, 0.2));
    const podInf = this.podsMesh.morphTargetInfluences!;
    podInf[M_HALF] = curl < 0.5 ? curl * 2 : 2 - curl * 2;
    podInf[M_FULL] = curl < 0.5 ? 0 : curl * 2 - 1;
    podInf[M_PUFF] = this.puffLevel * (1 - window01(b, 0, 0.06));
    podInf[M_GRIN] = 0;
    this.eyeFrame.scale.setScalar(Math.max(1e-4, 1 - window01(b, 0.02, 0.07)));
    this.foliage.morphTargetInfluences![M_WILT] = window01(b, 0, 0.3);
    this.flowersMesh.morphTargetInfluences![M_WILT] = 0;

    // The stem crumples down into the mound.
    const sb = this.stemBones;
    const fold = easeOutCubic(window01(b, 0.02, 0.28));
    sb[0]!.scale.set(Math.max(1e-4, 1 + 0.4 * fold - 1.4 * window01(b, 0.2, 0.2)), Math.max(1e-4, 1 - fold), Math.max(1e-4, 1 + 0.4 * fold - 1.4 * window01(b, 0.2, 0.2)));
    for (let k = 1; k < 4; k++) {
      sb[k]!.rotation.z = Math.sin(k * 2.1) * 0.6 * fold;
      sb[k]!.rotation.x = Math.cos(k * 1.7) * 0.5 * fold;
    }

    // The mound jumps, scorches and smoulders, then sinks away.
    const jolt = Math.sin(Math.PI * window01(b, 0, 0.16));
    const gone = Math.pow(window01(b, 0.32, 0.36), 1.5);
    this.soil.scale.set(Math.max(1e-3, (1 + 0.15 * jolt) * (1 - gone)), Math.max(1e-3, (1 - 0.35 * jolt) * (1 - gone)), Math.max(1e-3, (1 + 0.15 * jolt) * (1 - gone)));
    this.soil.position.y = -0.04 * gone;
    if (this.soilOwn) {
      this.soilOwn.color.copy(WHITE).lerp(SCORCH, smoothstep(0, 0.08, b) * 0.9);
      this.soilOwn.emissive.copy(EMBER).multiplyScalar(0.22 * (1 - window01(b, 0.04, 0.4)));
    }

    // A white-hot flash that fades to embers.
    const flash = 1 - window01(b, 0, 0.25);
    this.podMaterial.color.copy(WHITE).lerp(RIPE, 0.9);
    this.podMaterial.emissive.copy(HOT);
    this.podMaterial.emissiveIntensity = 0.3 + 0.9 * flash;
    this.glow = this.podMaterial.emissiveIntensity;
    if (this.foliageOwn && this.flowersOwn) {
      this.foliageOwn.emissive.copy(JUICE).lerp(HOT, 0.6 * flash);
      this.foliageOwn.emissiveIntensity = 0.26 + 0.3 * flash;
      this.flowersOwn.emissiveIntensity = 0.3 + 0.3 * flash;
    }
    this.haloMaterial.opacity = 0.85 * flash * flash;
    this.halo.scale.setScalar(1.6 + 1.8 * easeOutCubic(window01(b, 0, 0.25)));
  }

  dispose(): void {
    this.root.removeFromParent();
    this.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.podMaterial.dispose();
    this.lidMaterial.dispose();
    this.haloMaterial.dispose();
    this.foliageOwn?.dispose();
    this.flowersOwn?.dispose();
    this.soilOwn?.dispose();
  }
}

export const BURST_BALSAM: PlantSpecies = {
  id: "burst-balsam",
  name: "Burst Balsam",
  blurb: "A fizzy, giggly garden balsam that swells up when a zombie gets close, then bursts in a shower of seeds and petals.",
  createModel: () => new BurstBalsamModel(),
  fieldScale: 1.2,
  combat: {
    maxHealth: 80,
    // The leafy middle reaches about this far ahead of the tile centre.
    front: 0.6,
    burst: { damage: 400, fuse: 0.9, trigger: 2.6, radius: 1 },
  },
  seed: { cost: 125, cooldown: 30 },
  hitVolumes: [new Box3(new Vector3(-0.45, 0, -0.45), new Vector3(0.45, 0.75, 0.45)), new Box3(new Vector3(-0.3, 0.7, -0.28), new Vector3(0.32, 1.44, 0.34))],
  portrait: {
    camera: new Vector3(1.35, 1.75, 3.4),
    target: new Vector3(0.02, 0.78, 0.05),
    fov: 30,
  },
};
