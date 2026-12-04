import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  type ColorRepresentation,
  DataTexture,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  LinearFilter,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  Quaternion,
  RGBAFormat,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { blobGeometry, rockGeometry } from "../../geometry/organic.ts";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { cartoon } from "../../render/materials.ts";
import { easeInOutSine, easeOutBack, easeOutElastic, Spring, window01 } from "../../utils/easing.ts";
import { damp } from "../../utils/math.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { soilMoundGeometry } from "../parts/soil.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import type { PlantMood, PlantSpecies } from "../types.ts";

/**
 * THORN BASTION: a golden barrel cactus (Echinocactus grusonii) character.
 *
 * A big, glossy green globe with 22 deep rounded ribs sits in a fresh soil
 * mound. Woolly areoles march down every rib, each bristling with a star of
 * golden radial spines and one to three stout curved centrals. On top, a
 * woolly golden crown wears a ring of small bright yellow flowers.
 *
 * Personality: a brave, stubborn, slightly grumpy-proud little fortress with
 * bushy brows and a woolly moustache. It breathes slowly, puffs its chest
 * and lifts its chin now and then, braces and bristles when a zombie comes
 * near, and every bite it takes is answered with a sharp flare of spines, a
 * golden glint and a smug little smirk.
 *
 * Damage is never shown as numbers: spines snap off and fly away, bite-shaped
 * chunks and cracks appear in the ribs, the globe shrivels and sags, the
 * green fades to dull olive straw, the crown wool goes ragged, the flowers
 * drop and the eyes grow tired. Defeat: it topples, deflates and crumbles
 * into the soil.
 */

const C = {
  skin: 0x45a63d,
  skinLow: 0x2b7a33,
  skinTop: 0x93d356,
  crest: 0x86cc55,
  gloss: 0xd2f29a,
  valley: 0x17532a,
  cheek: 0xf2937a,
  woolDeep: 0xd9ae4c,
  wool: 0xf6e4ad,
  woolTop: 0xfff8e2,
  brow: 0x6b4210,
  browLight: 0xa8721e,
  stache: 0xf6df98,
  stacheDeep: 0xd5a94a,
  mouth: 0x3a1a10,
  mouthInner: 0x7a2c1c,
  teeth: 0xfffbe8,
  lid: 0x5db547,
  lash: 0x1b4a22,
  iris: 0x8a5a12,
  spineBase: 0xa8620f,
  spine: 0xffcf2e,
  spineTip: 0xfff4c2,
  petal: 0xffc414,
  petalTip: 0xfff27a,
  petalHeart: 0xe07c10,
  bud: 0xd6d24a,
  flesh: 0xe9f0b4,
  fleshRim: 0xa9c766,
  crack: 0x2c3517,
  pebbles: [0xaaa398, 0xc6bca6, 0x8c867c, 0xb59f86] as const,
} as const;

/** Colour multipliers and warm glows the plant fades towards as it is eaten (green → dull olive straw). */
const WILT = {
  body: new Color(0xe8e0cc),
  wool: new Color(0xcdb68c),
  spines: new Color(0xc9b08c),
} as const;
const WHITE = new Color(0xffffff);
const SPINE_GLOW = new Color(0x3a2800);
const GLINT_GOLD = new Color(0xffc22e);
const Y_AXIS = new Vector3(0, 1, 0);

// --- The globe -------------------------------------------------------------------

const RIBS = 22;
/** Horizontal radius of the smooth globe at its waist. */
const R = 0.6;
const RV_TOP = 0.47;
const RV_BOTTOM = 0.43;
const CY = 0.45;
/** The crown sits in a shallow dimple. */
const DIP = 0.06;
const RIB_DEPTH = 0.13;
const RIB_MEAN = 0.72;
const COLS_PER_RIB = 6;
const ROWS = 24;
/** Arc length per radian of polar angle (roughly): converts surface offsets to angles. */
const ARC_ALPHA = 0.5;

/** The face: azimuth from +X (the lane) towards +Z (the camera); polar angles from the crown. */
const FACE_AZ = 1.15;
const FACE_ALPHA = 0.98;
const EYE_ALPHA = 0.8;
const EYE_DELTA = 0.29;
const EYE_RADIUS = 0.13;
const STACHE_W = -0.17;
/** Where bites land: the front (+X) rib crest at this polar angle. */
const BITE_ALPHA = 1.22;

const GROW_SECONDS = 1.7;
const FIELD_SCALE = 1.45;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Smooth radius at a polar angle: a full, slightly barrel-ish globe. */
const rS = (alpha: number) => R * Math.pow(Math.max(0, Math.sin(alpha)), 0.8);
const rv = (alpha: number) => RV_TOP + (RV_BOTTOM - RV_TOP) * smoothstep(1.2, 1.95, alpha);
const yAt = (alpha: number) => CY + rv(alpha) * Math.cos(alpha) - DIP * Math.exp(-((alpha / 0.3) ** 2));

/** Elliptical distance from the face centre (about 1 at the edge of the face). */
function faceDistance(phi: number, alpha: number): number {
  return Math.hypot(wrap(phi - FACE_AZ) / 0.6, (alpha - FACE_ALPHA) / 0.55);
}

/** 1 on a rib crest, 0 in a groove: broad rounded crests, deep narrow grooves. */
const ribShape = (phi: number) => Math.pow(0.5 + 0.5 * Math.cos(RIBS * phi), 0.6);

/** How pronounced the ribs are here: they converge at the crown and soften under the face. */
function ribAmount(phi: number, alpha: number): number {
  const face = 1 - smoothstep(0.55, 1.1, faceDistance(phi, alpha));
  return RIB_DEPTH * smoothstep(0.06, 0.42, alpha) * (1 - 0.55 * smoothstep(2.3, 3.05, alpha)) * (1 - 0.74 * face);
}

type SurfaceFn = (phi: number, alpha: number, out: Vector3) => Vector3;

function surfacePoint(phi: number, alpha: number, out: Vector3): Vector3 {
  const r = rS(alpha) * (1 + ribAmount(phi, alpha) * (ribShape(phi) - RIB_MEAN));
  return out.set(r * Math.cos(phi), yAt(alpha), r * Math.sin(phi));
}

function smoothPoint(phi: number, alpha: number, out: Vector3): Vector3 {
  const r = rS(alpha);
  return out.set(r * Math.cos(phi), yAt(alpha), r * Math.sin(phi));
}

const _fa = new Vector3();
const _fb = new Vector3();
const _dPhi = new Vector3();
const _dAlpha = new Vector3();

/** Outward normal of a surface function by finite differences. */
function normalOf(fn: SurfaceFn, phi: number, alpha: number, out: Vector3): Vector3 {
  const e = 1e-3;
  const a = Math.min(Math.PI - 0.004, Math.max(0.004, alpha));
  fn(phi + e, a, _fa);
  fn(phi - e, a, _fb);
  _dPhi.subVectors(_fa, _fb);
  fn(phi, a + e, _fa);
  fn(phi, a - e, _fb);
  _dAlpha.subVectors(_fa, _fb);
  out.crossVectors(_dPhi, _dAlpha);
  if (out.lengthSq() < 1e-16) return out.set(0, alpha < 1.5 ? 1 : -1, 0);
  return out.normalize();
}

/** Soft dents the shrivelling globe develops (away from the face). */
const DENTS = [
  { phi: 0.3, alpha: 1.6, size: 0.32, depth: 0.045 },
  { phi: 2.15, alpha: 0.95, size: 0.36, depth: 0.042 },
  { phi: -0.85, alpha: 1.3, size: 0.3, depth: 0.04 },
] as const;

/**
 * Morph 0 of the globe: what heavy damage does to it. The crown sinks, the
 * flanks slump outward, the grooves deepen as it dries (a shrivelled cactus
 * shows its ribs), soft dents appear and the ribs wrinkle. The face is kept.
 */
function sagDelta(phi: number, alpha: number, out: Vector3): Vector3 {
  const keep = smoothstep(0.75, 1.15, faceDistance(phi, alpha));
  const crown = -0.075 * Math.exp(-((alpha / 0.4) ** 2));
  const bulge = 0.03 * Math.exp(-(((alpha - 1.75) / 0.45) ** 2));
  let dent = 0;
  for (const d of DENTS) {
    const dp = wrap(phi - d.phi) * Math.max(0.3, Math.sin(alpha));
    dent += d.depth * Math.exp(-(dp * dp + (alpha - d.alpha) ** 2) / (d.size * d.size));
  }
  const mid = smoothstep(0.2, 0.6, alpha) * (1 - smoothstep(2.4, 2.9, alpha));
  const shrivel = -0.03 * (1 - ribShape(phi)) * mid;
  const wrinkle = 0.008 * Math.sin(alpha * 13 + 2 * Math.sin(phi * 3)) * mid;
  const radial = (bulge - dent + shrivel + wrinkle) * keep;
  return out.set(Math.cos(phi) * radial, crown * keep, Math.sin(phi) * radial);
}

// --- Bite notches ------------------------------------------------------------------

interface Notch {
  phi: number;
  alpha: number;
  /** Radius on the surface. */
  size: number;
  /** Health fraction at (or below) which this bite has been taken. */
  at: number;
}

/** Bites taken out of the ribs, in order: on the front (where the jaws land) and the top (seen from the camera). */
const NOTCHES: readonly Notch[] = [
  { phi: 0.12, alpha: 0.7, size: 0.115, at: 0.8 },
  { phi: 0.04, alpha: 1.32, size: 0.11, at: 0.6 },
  { phi: 0.5, alpha: 0.38, size: 0.1, at: 0.4 },
  { phi: 2.2, alpha: 0.58, size: 0.11, at: 0.2 },
];
const NOTCH_DEPTH = 0.06;

/** Distance from a notch centre, scaled so the scalloped (tooth-marked) bite edge is at 1. */
function notchRadius(k: number, phi: number, alpha: number): number {
  const n = NOTCHES[k]!;
  const u = wrap(phi - n.phi) * rS(n.alpha);
  const v = (alpha - n.alpha) * ARC_ALPHA;
  const psi = Math.atan2(v, u);
  const edge = 1 + 0.1 * (Math.abs(Math.cos(4 * psi + k)) - 0.6);
  return Math.hypot(u, v) / (n.size * edge);
}

interface NotchFrame {
  normal: Vector3;
  plane: Vector3;
}

let notchFrames: NotchFrame[] | null = null;

/** Each bite slices the globe with a plane NOTCH_DEPTH under the surface. */
function frames(): NotchFrame[] {
  notchFrames ??= NOTCHES.map((n) => {
    const centre = smoothPoint(n.phi, n.alpha, new Vector3());
    const normal = normalOf(smoothPoint, n.phi, n.alpha, new Vector3());
    return { normal, plane: centre.addScaledVector(normal, -NOTCH_DEPTH) };
  });
  return notchFrames;
}

const _nd = new Vector3();

/** Morph `k + 1`: the skin inside bite `k` is pushed down onto its cut plane (steep tooth-marked walls at the edge). */
function notchDelta(k: number, phi: number, alpha: number, p: Vector3, out: Vector3): Vector3 {
  out.set(0, 0, 0);
  const rn = notchRadius(k, phi, alpha);
  if (rn >= 1) return out;
  const f = frames()[k]!;
  const w = 1 - smoothstep(0.7, 1, rn);
  const above = _nd.subVectors(p, f.plane).dot(f.normal);
  if (above > 0) out.copy(f.normal).multiplyScalar(-above * w);
  return out;
}

// --- A geometry builder with relative morph targets ---------------------------------------

type PaintFn = (p: Vector3, n: Vector3, out: Color) => void;
type DeltaFn = (k: number, p: Vector3, n: Vector3, out: Vector3) => boolean;

const _bp = new Vector3();
const _bn = new Vector3();
const _bc = new Color();
const _bt = new Vector3();

/**
 * Builds one indexed geometry with colours and any number of relative morph
 * targets (offsets from the base shape). Vertices that a morph does not move
 * get zero offsets, so a damaged, posed or blooming variant of a part costs
 * no extra draw calls and shares its buffers with every other plant.
 */
class MorphBuilder {
  private readonly morphs: number;
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];
  private readonly dPositions: number[][];
  private readonly dNormals: number[][];

  constructor(morphs: number) {
    this.morphs = morphs;
    this.dPositions = Array.from({ length: morphs }, () => []);
    this.dNormals = Array.from({ length: morphs }, () => []);
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(p: Vector3, n: Vector3, c: Color, dp?: readonly (Vector3 | null)[], dn?: readonly (Vector3 | null)[]): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(c.r, c.g, c.b);
    for (let k = 0; k < this.morphs; k++) {
      const a = dp?.[k];
      const b = dn?.[k];
      this.dPositions[k]!.push(a ? a.x : 0, a ? a.y : 0, a ? a.z : 0);
      this.dNormals[k]!.push(b ? b.x : 0, b ? b.y : 0, b ? b.z : 0);
    }
    return this.vertexCount - 1;
  }

  /** A triangle wound to face `outward`. */
  facing(a: number, b: number, c: number, outward: Vector3): this {
    const P = this.positions;
    const e1x = P[b * 3]! - P[a * 3]!;
    const e1y = P[b * 3 + 1]! - P[a * 3 + 1]!;
    const e1z = P[b * 3 + 2]! - P[a * 3 + 2]!;
    const e2x = P[c * 3]! - P[a * 3]!;
    const e2y = P[c * 3 + 1]! - P[a * 3 + 1]!;
    const e2z = P[c * 3 + 2]! - P[a * 3 + 2]!;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    if (nx * outward.x + ny * outward.y + nz * outward.z >= 0) this.indices.push(a, b, c);
    else this.indices.push(a, c, b);
    return this;
  }

  triangle(a: number, b: number, c: number): this {
    this.indices.push(a, b, c);
    return this;
  }

  /**
   * A whole part placed by `matrix`. Each morph can place it somewhere else
   * (`targets[k]`) or offset its vertices with `delta`.
   */
  add(
    geometry: BufferGeometry,
    matrix: Matrix4,
    options: { targets?: readonly (Matrix4 | null)[]; delta?: DeltaFn; color?: ColorRepresentation; paint?: PaintFn } = {},
  ): this {
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const pos = geometry.attributes.position!;
    const nor = geometry.attributes.normal!;
    const col = geometry.attributes.color;
    const tint = new Color(options.color ?? 0xffffff);
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const targets = options.targets ?? [];
    const targetNormals = targets.map((m) => (m ? new Matrix3().getNormalMatrix(m) : null));
    const base = this.vertexCount;
    const dp: (Vector3 | null)[] = [];
    const dn: (Vector3 | null)[] = [];
    for (let i = 0; i < pos.count; i++) {
      _bp.fromBufferAttribute(pos, i);
      _bn.fromBufferAttribute(nor, i);
      const p = _bp.clone().applyMatrix4(matrix);
      const n = _bn.clone().applyMatrix3(normalMatrix).normalize();
      if (col) _bc.fromBufferAttribute(col, i);
      else _bc.setRGB(1, 1, 1);
      _bc.multiply(tint);
      options.paint?.(p, n, _bc);
      for (let k = 0; k < this.morphs; k++) {
        const m = targets[k];
        dp[k] = null;
        dn[k] = null;
        if (m) {
          dp[k] = _bp.clone().applyMatrix4(m).sub(p);
          dn[k] = _bn.clone().applyMatrix3(targetNormals[k]!).normalize().sub(n);
        } else if (options.delta?.(k, p, n, _bt)) {
          dp[k] = _bt.clone();
        }
      }
      this.vertex(p, n, _bc, dp, dn);
    }
    if (geometry.index) for (let i = 0; i < geometry.index.count; i++) this.indices.push(base + geometry.index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.indices.push(base + i);
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.colors), 3));
    if (this.morphs > 0) {
      g.morphAttributes.position = this.dPositions.map((a) => new BufferAttribute(new Float32Array(a), 3));
      g.morphAttributes.normal = this.dNormals.map((a) => new BufferAttribute(new Float32Array(a), 3));
      g.morphTargetsRelative = true;
    }
    const count = this.vertexCount;
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// --- The body: ribbed globe, woolly areoles, bite patches and cracks -------------------------

/** Where the key light comes from, for painting a glossy sheen on the ribs. */
const KEY_DIR = new Vector3(-0.25, 0.85, 0.6).normalize();
const _c1 = new Color();

function skinColor(phi: number, alpha: number, n: Vector3, out: Color): Color {
  const rib = ribShape(phi);
  const ribbed = ribAmount(phi, alpha) / RIB_DEPTH;
  out.set(C.skin).lerp(_c1.set(C.skinLow), smoothstep(1.45, 2.8, alpha) * 0.85);
  out.lerp(_c1.set(C.skinTop), (1 - smoothstep(0.2, 0.95, alpha)) * 0.6);
  // Deep grooves, bright crests.
  out.lerp(_c1.set(C.valley), (1 - smoothstep(0, 0.55, rib)) * 0.8 * ribbed);
  out.lerp(_c1.set(C.crest), smoothstep(0.72, 1, rib) * 0.55 * ribbed);
  // A glossy sheen where the crests face the sun.
  const sheen = smoothstep(0.8, 0.97, n.dot(KEY_DIR)) * (0.35 + 0.65 * smoothstep(0.55, 1, rib));
  out.lerp(_c1.set(C.gloss), sheen * 0.6);
  // Rosy cheeks below and outside the eyes.
  for (const side of [-1, 1]) {
    const d = Math.hypot(wrap(phi - (FACE_AZ + side * 0.44)) / 0.13, (alpha - (EYE_ALPHA + 0.25)) / 0.09);
    out.lerp(_c1.set(C.cheek), Math.exp(-d * d) * 0.5);
  }
  out.offsetHSL(0, 0, (valueNoise3(Math.cos(phi) * 5, alpha * 5, Math.sin(phi) * 5, 4) - 0.5) * 0.05);
  return out;
}

/** Polar angle of body row `i`: rows are a little denser near the crown and the face. */
const rowAlpha = (i: number) => {
  const s = i / ROWS;
  return Math.PI * (s - 0.12 * Math.sin(Math.PI * s));
};

/** The woolly cushion of an areole: a soft little double pyramid around +Y. */
function tuftGeometry(): BufferGeometry {
  const sides = 6;
  const positions: number[] = [0, 1, 0, 0, -0.6, 0];
  const colors: number[] = [];
  const top = new Color(C.woolTop);
  const ring = new Color(C.wool);
  const under = new Color(C.woolDeep);
  colors.push(top.r, top.g, top.b, under.r, under.g, under.b);
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    positions.push(Math.cos(a), 0, Math.sin(a));
    colors.push(ring.r, ring.g, ring.b);
  }
  const index: number[] = [];
  for (let s = 0; s < sides; s++) {
    const a = 2 + s;
    const b = 2 + ((s + 1) % sides);
    index.push(0, b, a, 1, a, b);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

interface Areole {
  phi: number;
  alpha: number;
  /** Distance from the face (spines get shorter close to it). */
  face: number;
  point: Vector3;
  normal: Vector3;
  /** Around the globe (towards +phi) and down the rib. */
  around: Vector3;
  down: Vector3;
}

let areoleList: Areole[] | null = null;

/** Areoles along every rib crest, staggered between neighbouring ribs, leaving the face clear. */
function areoles(): Areole[] {
  if (areoleList) return areoleList;
  const list: Areole[] = [];
  for (let k = 0; k < RIBS; k++) {
    const phi = (k / RIBS) * Math.PI * 2;
    for (let alpha = k % 2 === 0 ? 0.3 : 0.51; alpha < 2.3; alpha += 0.42) {
      const face = faceDistance(phi, alpha);
      if (face < 1) continue;
      const point = surfacePoint(phi, alpha, new Vector3());
      const normal = normalOf(surfacePoint, phi, alpha, new Vector3());
      const down = surfacePoint(phi, alpha + 1e-3, new Vector3()).sub(surfacePoint(phi, alpha - 1e-3, new Vector3()));
      down.addScaledVector(normal, -down.dot(normal)).normalize();
      const around = new Vector3().crossVectors(down, normal).normalize();
      list.push({ phi, alpha, face, point, normal, around, down });
    }
  }
  areoleList = list;
  return list;
}

/** A crack: a thin dark zig-zag ribbon on the skin, hidden just under it until `morph` pushes it out. */
function addCrack(mb: MorphBuilder, phi0: number, alpha0: number, angle: number, length: number, morph: number, seed: number): void {
  const rng = new Random(seed);
  const segments = 7;
  const centres: [number, number][] = [];
  let u = 0;
  let v = 0;
  let heading = angle;
  for (let s = 0; s <= segments; s++) {
    centres.push([u, v]);
    heading = angle + (s % 2 === 0 ? 1 : -1) * rng.range(0.25, 0.6);
    u += Math.cos(heading) * (length / segments);
    v += Math.sin(heading) * (length / segments);
  }
  const p = new Vector3();
  const n = new Vector3();
  const sag = new Vector3();
  const color = new Color(C.crack);
  const row: number[][] = [];
  const dp: (Vector3 | null)[] = [];
  const outward = new Vector3();
  for (let s = 0; s <= segments; s++) {
    const [cu, cv] = centres[s]!;
    const [nu, nv] = centres[Math.min(segments, s + 1)]!;
    const [pu, pv] = centres[Math.max(0, s - 1)]!;
    const du = nu - pu;
    const dv = nv - pv;
    const len = Math.hypot(du, dv) || 1;
    const width = 0.0085 * Math.pow(1 - s / segments, 0.8) + 0.0012;
    const pair: number[] = [];
    for (const side of [-1, 1]) {
      const eu = cu + (-dv / len) * side * width * 0.5;
      const ev = cv + (du / len) * side * width * 0.5;
      const alpha = alpha0 + ev / ARC_ALPHA;
      const phi = phi0 + eu / Math.max(0.05, rS(alpha));
      surfacePoint(phi, alpha, p);
      normalOf(surfacePoint, phi, alpha, n);
      sagDelta(phi, alpha, sag);
      const reveal = n.clone().multiplyScalar(0.0215);
      for (let k = 0; k < 5; k++) dp[k] = null;
      dp[0] = morph === 0 ? reveal.clone().add(sag) : sag.clone();
      if (morph > 0) dp[morph] = reveal;
      pair.push(mb.vertex(p.clone().addScaledVector(n, -0.018), n, color, dp));
      outward.copy(n);
    }
    row.push(pair);
  }
  for (let s = 0; s < segments; s++) {
    const [a, b] = row[s]!;
    const [c, d] = row[s + 1]!;
    mb.facing(a!, b!, c!, outward).facing(b!, d!, c!, outward);
  }
}

function buildBody(): BufferGeometry {
  // Morph 0: sag (shrivelled, dented); morphs 1–4: the bites.
  const mb = new MorphBuilder(1 + NOTCHES.length);
  const cols = RIBS * COLS_PER_RIB;
  const p = new Vector3();
  const n = new Vector3();
  const c = new Color();
  const dp: Vector3[] = Array.from({ length: 5 }, () => new Vector3());
  const dn: Vector3[] = Array.from({ length: 5 }, () => new Vector3());
  const tmp = new Vector3();
  const sagSurface: SurfaceFn = (ph, al, out) => surfacePoint(ph, al, out).add(sagDelta(ph, al, tmp));
  const notchSurfaces: SurfaceFn[] = NOTCHES.map((_, k) => (ph, al, out) => {
    surfacePoint(ph, al, out);
    return out.add(notchDelta(k, ph, al, out, tmp));
  });
  const morphed = new Vector3();
  for (let i = 0; i <= ROWS; i++) {
    const alpha = rowAlpha(i);
    for (let j = 0; j < cols; j++) {
      const phi = (j / cols) * Math.PI * 2;
      surfacePoint(phi, alpha, p);
      normalOf(surfacePoint, phi, alpha, n);
      skinColor(phi, alpha, n, c);
      sagDelta(phi, alpha, dp[0]!);
      normalOf(sagSurface, phi, alpha, morphed);
      dn[0]!.subVectors(morphed, n);
      NOTCHES.forEach((_, k) => {
        notchDelta(k, phi, alpha, p, dp[k + 1]!);
        if (dp[k + 1]!.lengthSq() > 0) {
          normalOf(notchSurfaces[k]!, phi, alpha, morphed);
          dn[k + 1]!.subVectors(morphed, n);
        } else {
          dn[k + 1]!.set(0, 0, 0);
        }
      });
      mb.vertex(p, n, c, dp, dn);
    }
  }
  for (let i = 0; i < ROWS; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * cols + j;
      const b = i * cols + ((j + 1) % cols);
      mb.triangle(a, b, a + cols).triangle(b, b + cols, a + cols);
    }
  }

  // Woolly areoles on the rib crests (a bite takes the ones it covers).
  const tuft = tuftGeometry();
  for (const ar of areoles()) {
    const s = ar.alpha < 0.45 ? 1.3 : 1;
    const m = new Matrix4()
      .makeBasis(ar.down, ar.normal, ar.around)
      .scale(new Vector3(0.03 * s, 0.017 * s, 0.024 * s))
      .setPosition(ar.point.clone().addScaledVector(ar.normal, 0.003));
    const sag = sagDelta(ar.phi, ar.alpha, new Vector3());
    const gone = NOTCHES.map((_, k) => notchRadius(k, ar.phi, ar.alpha) < 1);
    mb.add(tuft, m, {
      delta: (k, _p, _n, out) => {
        if (k === 0) return !!out.copy(sag);
        if (!gone[k - 1]) return false;
        out.copy(ar.normal).multiplyScalar(-0.08);
        return true;
      },
    });
  }

  // Bitten patches: pale flesh on each cut plane, with a scalloped tooth-marked edge.
  // Hidden deep inside until their bite's morph brings them out with the dent.
  const flesh = new Color(C.flesh);
  const fleshRim = new Color(C.fleshRim);
  frames().forEach((f, k) => {
    const notch = NOTCHES[k]!;
    const rings = 3;
    const segments = 20;
    const reveal = f.normal.clone().multiplyScalar(0.064);
    const vertexAt = (rho: number, psi: number): number => {
      const edge = 1 + 0.1 * (Math.abs(Math.cos(4 * psi + k)) - 0.6);
      const u = rho * notch.size * edge * Math.cos(psi);
      const v = rho * notch.size * edge * Math.sin(psi);
      const alpha = notch.alpha + v / ARC_ALPHA;
      const phi = notch.phi + u / rS(notch.alpha);
      smoothPoint(phi, alpha, p);
      p.addScaledVector(f.normal, -tmp.subVectors(p, f.plane).dot(f.normal));
      c.copy(flesh).lerp(fleshRim, smoothstep(0.45, 0.8, rho));
      c.offsetHSL(0, 0, (valueNoise3(u * 60, v * 60, k, 7) - 0.5) * 0.06);
      const deltas: (Vector3 | null)[] = [sagDelta(phi, alpha, new Vector3()), null, null, null, null];
      deltas[k + 1] = reveal;
      return mb.vertex(p.clone().addScaledVector(f.normal, -0.06), f.normal, c, deltas);
    };
    const centre = vertexAt(0, 0);
    const ring: number[][] = [];
    for (let r = 1; r <= rings; r++) {
      const list: number[] = [];
      for (let s = 0; s < segments; s++) list.push(vertexAt((0.8 * r) / rings, (s / segments) * Math.PI * 2));
      ring.push(list);
    }
    for (let s = 0; s < segments; s++) mb.facing(centre, ring[0]![s]!, ring[0]![(s + 1) % segments]!, f.normal);
    for (let r = 0; r < rings - 1; r++) {
      for (let s = 0; s < segments; s++) {
        const a = ring[r]![s]!;
        const b = ring[r]![(s + 1) % segments]!;
        const d = ring[r + 1]![s]!;
        const e = ring[r + 1]![(s + 1) % segments]!;
        mb.facing(a, d, b, f.normal).facing(b, d, e, f.normal);
      }
    }
    // Cracks running out from the bite.
    for (let j = 0; j < 3; j++) {
      const psi = k * 1.3 + 0.4 + j * 2.1;
      const edge = 1 + 0.1 * (Math.abs(Math.cos(4 * psi + k)) - 0.6);
      const u = 0.92 * notch.size * edge * Math.cos(psi);
      const v = 0.92 * notch.size * edge * Math.sin(psi);
      const alpha = notch.alpha + v / ARC_ALPHA;
      addCrack(mb, notch.phi + u / rS(notch.alpha), alpha, psi, notch.size * (0.9 + 0.25 * j), k + 1, 100 + k * 7 + j);
    }
  });
  // Cracks from drying out, revealed by the sag.
  addCrack(mb, 2.55, 1.15, 1.2, 0.13, 0, 301);
  addCrack(mb, -0.35, 0.95, -0.5, 0.12, 0, 302);
  addCrack(mb, 0.55, 1.78, 2.6, 0.11, 0, 303);
  addCrack(mb, 1.5, 1.65, 0.3, 0.1, 0, 304);
  return mb.build();
}

// --- The face: eye whites, bushy brows, woolly moustache, mouth (expression morphs) ---------

interface BrowShape {
  /** Height above the eye line at the inner and outer ends, and the arch between. */
  inner: number;
  outer: number;
  arch: number;
  /** How far the inner ends pull together. */
  pinch: number;
}

interface StacheShape {
  droop: number;
  curl: number;
  spread: number;
  puff: number;
}

interface MouthShape {
  centre: number;
  width: number;
  /** Corners up (+) or down (−). */
  smile: number;
  /** One corner up, the other down. */
  skew: number;
  open: number;
  /** 0 = a wide letterbox, 1 = a round "o". */
  round: number;
  /** How much of the opening shows teeth. */
  teeth: number;
  wave: number;
}

interface FaceShape {
  brows: readonly [BrowShape, BrowShape];
  stache: readonly [StacheShape, StacheShape];
  mouth: MouthShape;
}

const brow = (inner: number, outer: number, arch = 0.012, pinch = 0): BrowShape => ({ inner, outer, arch, pinch });
const stache = (droop: number, curl: number, spread = 1, puff = 1): StacheShape => ({ droop, curl, spread, puff });
const mouth = (o: Partial<MouthShape>): MouthShape => ({ centre: -0.268, width: 0.092, smile: -0.016, skew: 0, open: 0.011, round: 0, teeth: 0, wave: 0, ...o });

/** Resting face: stern and determined. (Index 0 is the lane side, 1 the camera side.) */
const NEUTRAL: FaceShape = {
  brows: [brow(0.148, 0.178, 0.012), brow(0.148, 0.178, 0.012)],
  stache: [stache(0.014, 0), stache(0.014, 0)],
  mouth: mouth({}),
};

/** Expression morphs, in order. */
const EXPRESSION = { angry: 0, smug: 1, hurt: 2, happy: 3, shock: 4 } as const;
const EXPRESSIONS: readonly FaceShape[] = [
  // Angry: brows slammed down and together, moustache bristling, gritted teeth.
  {
    brows: [brow(0.082, 0.19, -0.004, 0.018), brow(0.082, 0.19, -0.004, 0.018)],
    stache: [stache(0.004, -0.006, 1.1, 1.15), stache(0.004, -0.006, 1.1, 1.15)],
    mouth: mouth({ centre: -0.266, width: 0.088, smile: -0.016, open: 0.021, teeth: 0.85 }),
  },
  // Smug: one brow cocked, moustache twitched up on one side, a lopsided smirk.
  {
    brows: [brow(0.122, 0.15, 0.006), brow(0.19, 0.205, 0.022)],
    stache: [stache(0.01, 0.004), stache(-0.004, 0.04, 1.05, 1.05)],
    mouth: mouth({ centre: -0.256, width: 0.074, smile: 0.012, skew: 0.02, open: 0.007 }),
  },
  // Hurt: worried brows, drooping moustache, a wobbly grimace.
  {
    brows: [brow(0.192, 0.122, 0, -0.008), brow(0.192, 0.122, 0, -0.008)],
    stache: [stache(0.034, -0.006, 0.96, 0.95), stache(0.034, -0.006, 0.96, 0.95)],
    mouth: mouth({ centre: -0.268, width: 0.08, smile: -0.02, open: 0.017, teeth: 0.65, wave: 0.006 }),
  },
  // Happy: brows up, moustache curled up, a wide open grin.
  {
    brows: [brow(0.178, 0.19, 0.02), brow(0.178, 0.19, 0.02)],
    stache: [stache(-0.004, 0.034, 1.05, 1.05), stache(-0.004, 0.034, 1.05, 1.05)],
    mouth: mouth({ centre: -0.255, width: 0.09, smile: 0.03, open: 0.024, teeth: 0.35 }),
  },
  // Shock: brows flying, a round "o".
  {
    brows: [brow(0.205, 0.215, 0.024), brow(0.205, 0.215, 0.024)],
    stache: [stache(0, 0.016, 1.1, 1.05), stache(0, 0.016, 1.1, 1.05)],
    mouth: mouth({ centre: -0.272, width: 0.042, smile: 0, open: 0.038, round: 1 }),
  },
];

const _fn = new Vector3();

/** A point on the face: `u` across (towards +phi), `w` up from the eye line, lifted off the skin. */
function facePoint(u: number, w: number, lift: number, outP: Vector3, outN = _fn): Vector3 {
  const alpha = EYE_ALPHA - w / ARC_ALPHA;
  const phi = FACE_AZ + u / rS(alpha);
  surfacePoint(phi, alpha, outP);
  normalOf(surfacePoint, phi, alpha, outN);
  return outP.addScaledVector(outN, lift);
}

const EYE_U = () => rS(EYE_ALPHA) * Math.sin(EYE_DELTA);

/** How far the eyeballs stand out of the skin near a face point (a smooth, generous envelope, so brows ride over them). */
function eyeBulge(u: number, w: number): number {
  let h = 0;
  for (const side of [-1, 1]) {
    const d = Math.hypot(u - side * EYE_U(), w);
    h = Math.max(h, 0.68 * EYE_RADIUS * smoothstep(1.3 * EYE_RADIUS, 0.4 * EYE_RADIUS, d));
  }
  return h;
}

/** Placement of one fuzzy lump of a brow or moustache: flattened onto the skin, stretched along its line. */
function lumpMatrix(u: number, w: number, du: number, dw: number, r: number, lift: number, shape: readonly [number, number, number]): Matrix4 {
  const centre = facePoint(u, w, 0, new Vector3(), new Vector3());
  const n = _fn.clone();
  const ahead = facePoint(u + du * 0.01, w + dw * 0.01, 0, new Vector3());
  const behind = facePoint(u - du * 0.01, w - dw * 0.01, 0, new Vector3());
  const along = ahead.sub(behind);
  along.addScaledVector(n, -along.dot(n)).normalize();
  const up = new Vector3().crossVectors(n, along);
  return new Matrix4()
    .makeBasis(along, up, n)
    .scale(new Vector3(shape[0] * r, shape[1] * r, shape[2] * r))
    .setPosition(centre.addScaledVector(n, lift));
}

function browLumps(s: BrowShape, side: number): Matrix4[] {
  const K = 7;
  const inU = side * (0.03 - s.pinch);
  const outU = side * 0.225;
  return Array.from({ length: K }, (_, j) => {
    const t = j / (K - 1);
    const u = inU + (outU - inU) * t;
    const w = s.inner + (s.outer - s.inner) * t + s.arch * Math.sin(Math.PI * t);
    const dw = s.outer - s.inner + s.arch * Math.PI * Math.cos(Math.PI * t);
    const r = 0.041 - 0.012 * t;
    return lumpMatrix(u, w, outU - inU, dw, r, r * 0.3 + eyeBulge(u, w), [1.3, 0.8, 0.72]);
  });
}

function stacheLumps(s: StacheShape, side: number): Matrix4[] {
  const K = 6;
  return Array.from({ length: K }, (_, j) => {
    const t = j / (K - 1);
    const u = side * (0.016 + 0.14 * s.spread * t);
    const w = STACHE_W - s.droop * t * t + s.curl * t * t * t + 0.012 * Math.sin(Math.PI * t);
    const dw = -2 * s.droop * t + 3 * s.curl * t * t + 0.012 * Math.PI * Math.cos(Math.PI * t);
    const r = (0.044 - 0.022 * t) * s.puff;
    return lumpMatrix(u, w, side * 0.14 * s.spread, dw, r, r * 0.5, [1.2, 0.95, 0.8]);
  });
}

const MOUTH_COLUMNS = 16;

/** The mouth outline for a shape: per column, (u, top w, bottom w, bottom of the teeth). */
function mouthOutline(s: MouthShape): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let j = 0; j <= MOUTH_COLUMNS; j++) {
    const x = -1 + (2 * j) / MOUTH_COLUMNS;
    const hs = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x), 2 + 4 * (1 - s.round))), 0.5);
    const centre = s.centre + s.smile * x * x + s.skew * x + s.wave * Math.sin(3 * Math.PI * x);
    const half = 0.0024 + s.open * hs;
    const top = centre + half;
    const bottom = centre - half;
    out.push([s.width * x, top, bottom, top - s.teeth * (top - bottom)]);
  }
  return out;
}

function buildFace(eyes: CartoonEyes): BufferGeometry {
  const mb = new MorphBuilder(EXPRESSIONS.length);
  mb.add(eyes.scleraGeometry, new Matrix4().makeRotationY(-FACE_AZ));

  // Brows and moustache: chains of fuzzy lumps that the expressions move around.
  const lump = new SphereGeometry(1, 7, 5);
  const browPaint: PaintFn = (p, n, out) => {
    out.set(C.brow).lerp(_c1.set(C.browLight), smoothstep(-0.1, 0.9, n.y));
    out.offsetHSL(0, 0, (valueNoise3(p.x * 90, p.y * 90, p.z * 90, 2) - 0.5) * 0.1);
  };
  const stachePaint: PaintFn = (p, n, out) => {
    out.set(C.stacheDeep).lerp(_c1.set(C.stache), smoothstep(-0.5, 0.5, n.y));
    out.offsetHSL(0, 0, (valueNoise3(p.x * 90, p.y * 90, p.z * 90, 3) - 0.5) * 0.1);
  };
  [-1, 1].forEach((side, i) => {
    const brows = browLumps(NEUTRAL.brows[i]!, side);
    const browTargets = EXPRESSIONS.map((e) => browLumps(e.brows[i]!, side));
    brows.forEach((m, j) => mb.add(lump, m, { targets: browTargets.map((t) => t[j]!), paint: browPaint }));
    const staches = stacheLumps(NEUTRAL.stache[i]!, side);
    const stacheTargets = EXPRESSIONS.map((e) => stacheLumps(e.stache[i]!, side));
    staches.forEach((m, j) => mb.add(lump, m, { targets: stacheTargets.map((t) => t[j]!), paint: stachePaint }));
  });

  // Mouth: a dark opening with a band of teeth along its top edge.
  const base = mouthOutline(NEUTRAL.mouth);
  const targets = EXPRESSIONS.map((e) => mouthOutline(e.mouth));
  const outward = facePoint(0, NEUTRAL.mouth.centre, 0, new Vector3(), new Vector3()) && _fn.clone();
  const p = new Vector3();
  const n = new Vector3();
  const q = new Vector3();
  const point = (u: number, w: number, lift: number) => facePoint(u, w, lift, p, n).clone();
  const strip = (row: 1 | 2 | 3, lift: number, color: ColorRepresentation) => {
    const list: number[] = [];
    const c = new Color(color);
    base.forEach((b, j) => {
      const at = point(b[0], b[row], lift);
      const deltas = targets.map((t) => point(t[j]![0], t[j]![row], lift).sub(at));
      list.push(mb.vertex(at, q.copy(n), c, deltas));
    });
    return list;
  };
  const top = strip(1, 0.006, C.mouth);
  const bottom = strip(2, 0.006, C.mouthInner);
  const teethTop = strip(1, 0.0074, C.teeth);
  const teethBottom = strip(3, 0.0074, C.teeth);
  for (let j = 0; j < MOUTH_COLUMNS; j++) {
    mb.facing(top[j]!, bottom[j]!, top[j + 1]!, outward).facing(top[j + 1]!, bottom[j]!, bottom[j + 1]!, outward);
    mb.facing(teethTop[j]!, teethBottom[j]!, teethTop[j + 1]!, outward).facing(teethTop[j + 1]!, teethBottom[j]!, teethBottom[j + 1]!, outward);
  }
  return mb.build();
}

// --- The crown: golden wool and a ring of flowers ----------------------------------------

const CROWN_Y = yAt(0) + 0.02;
const FLOWERS = 6;
const FLOWER_R = 0.074;
/** Crown morphs, in order. */
const CROWN = { closed: 0, dropA: 1, dropB: 2, dropC: 3, ragged: 4 } as const;

function buildCrown(): BufferGeometry {
  const mb = new MorphBuilder(5);
  const centre = new Vector3(0, CROWN_Y + 0.012, 0);
  // The woolly cushion. Ragged: clumps pulled out, stray tufts sticking up, flattened.
  const wool = blobGeometry({ detail: 2, seed: 17, roughness: 0.34, frequency: 3 });
  const woolM = new Matrix4().compose(centre, new Quaternion(), new Vector3(0.2, 0.085, 0.2));
  mb.add(wool, woolM, {
    paint: (p, _n, out) => {
      const t = (p.y - (CROWN_Y - 0.05)) / 0.13;
      out.set(C.woolDeep).lerp(_c1.set(C.wool), smoothstep(0.05, 0.5, t)).lerp(_c1.set(C.woolTop), smoothstep(0.55, 1, t));
      out.offsetHSL(0, 0, (valueNoise3(p.x * 40, p.y * 40, p.z * 40, 6) - 0.5) * 0.12);
    },
    delta: (k, p, _n, out) => {
      if (k !== CROWN.ragged) return false;
      const noise = valueNoise3(p.x * 16, p.y * 16, p.z * 16, 3);
      out.subVectors(p, centre);
      if (noise > 0.55) out.multiplyScalar(-0.38);
      else if (noise < 0.33) out.set(out.x * 0.22, 0.012, out.z * 0.22);
      else out.multiplyScalar(-0.12);
      out.y -= (p.y - centre.y) * 0.3;
      return true;
    },
  });

  // Small bright yellow flowers in a ring, each tilted outward, with buds between.
  const petal = new SphereGeometry(1, 5, 3);
  petal.scale(0.5, 0.12, 0.17);
  petal.translate(0.5, 0, 0);
  const petalPaint = (x: number, out: Color) => out.set(C.petalHeart).lerp(_c1.set(C.petal), smoothstep(0.05, 0.35, x)).lerp(_c1.set(C.petalTip), smoothstep(0.5, 1, x));
  const heart = new SphereGeometry(1, 6, 4);
  const bud = new SphereGeometry(1, 6, 4);
  for (let f = 0; f < FLOWERS; f++) {
    const a = (f / FLOWERS) * Math.PI * 2 + 0.35;
    const out = new Vector3(Math.cos(a), 0, Math.sin(a));
    const anchor = new Vector3(out.x * 0.125, CROWN_Y + 0.062, out.z * 0.125);
    const up = new Vector3(0, Math.cos(0.62), 0).addScaledVector(out, Math.sin(0.62));
    const tilt = new Quaternion().setFromUnitVectors(Y_AXIS, up);
    const place = new Matrix4().compose(anchor, tilt, new Vector3(1, 1, 1));
    const group = CROWN.dropA + (f % 3);
    const wither: DeltaFn = (k, p, _n, o) => {
      if (k !== group) return false;
      // Shrink into the anchor: offset = anchor + (p - anchor) * 0.16 - p.
      o.subVectors(anchor, p).multiplyScalar(0.84).addScaledVector(up, -0.018);
      return true;
    };
    for (let k = 0; k < 9; k++) {
      const spin = new Matrix4().makeRotationY((k / 9) * Math.PI * 2 + f);
      const open = place.clone().multiply(spin).multiply(new Matrix4().makeRotationZ(0.3)).scale(new Vector3(FLOWER_R, FLOWER_R, FLOWER_R));
      const closed = place.clone().multiply(spin).multiply(new Matrix4().makeRotationZ(1.38)).scale(new Vector3(FLOWER_R * 0.75, FLOWER_R * 0.8, FLOWER_R * 0.75));
      // Paint by distance along the petal (template x), before placing.
      const painted = petal.clone();
      const pos = painted.attributes.position!;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        petalPaint(pos.getX(i), _bc);
        colors.set([_bc.r, _bc.g, _bc.b], i * 3);
      }
      painted.setAttribute("color", new BufferAttribute(colors, 3));
      const targets: (Matrix4 | null)[] = [closed, null, null, null, null];
      mb.add(painted, open, { targets, delta: wither });
    }
    const heartM = place.clone().multiply(new Matrix4().compose(new Vector3(0, FLOWER_R * 0.12, 0), new Quaternion(), new Vector3(FLOWER_R * 0.3, FLOWER_R * 0.24, FLOWER_R * 0.3)));
    mb.add(heart, heartM, { color: C.petalHeart, delta: wither });
    // A bud between this flower and the next.
    const b = a + Math.PI / FLOWERS;
    const bo = new Vector3(Math.cos(b), 0, Math.sin(b));
    const bAnchor = new Vector3(bo.x * 0.16, CROWN_Y + 0.04, bo.z * 0.16);
    const bUp = new Vector3(0, Math.cos(0.75), 0).addScaledVector(bo, Math.sin(0.75));
    const budM = new Matrix4().compose(
      bAnchor.clone().addScaledVector(bUp, 0.018),
      new Quaternion().setFromUnitVectors(Y_AXIS, bUp),
      new Vector3(0.017, 0.03, 0.017),
    );
    mb.add(bud, budM, {
      paint: (p, _n, o) => o.set(C.bud).lerp(_c1.set(C.petal), smoothstep(0, 1, (p.clone().sub(bAnchor).dot(bUp) - 0.01) / 0.03)),
      delta: (k, p, _n, o) => {
        if (k !== group) return false;
        o.subVectors(bAnchor, p).multiplyScalar(0.7);
        return true;
      },
    });
  }
  return mb.build();
}

// --- Spines ------------------------------------------------------------------------------

/** One golden needle: three-sided, two segments, curving gently towards local +X. */
function needleGeometry(): BufferGeometry {
  const sides = 3;
  const bend = 0.7;
  const mid = 0.5;
  const positions: number[] = [];
  const colors: number[] = [];
  const ringColor = [new Color(C.spineBase), new Color(C.spine)];
  [0, mid].forEach((y, r) => {
    const radius = r === 0 ? 1 : 0.5;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      positions.push(bend * y * y + radius * Math.cos(a), y, radius * Math.sin(a));
      const c = ringColor[r]!;
      colors.push(c.r, c.g, c.b);
    }
  });
  const tip = new Color(C.spineTip);
  positions.push(bend, 1, 0);
  colors.push(tip.r, tip.g, tip.b);
  const index: number[] = [];
  for (let s = 0; s < sides; s++) {
    const a = s;
    const b = (s + 1) % sides;
    index.push(a, sides + a, b, b, sides + a, sides + b);
    index.push(sides + a, sides * 2, sides + b);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Every spine of the plant, shared by all instances (per-plant state lives in the model). */
interface SpineSet {
  count: number;
  /** Base position, outward normal at the areole. */
  pos: Float32Array;
  normal: Float32Array;
  /** Orientation at rest and fully flared (pointing straight out). */
  rest: Float32Array;
  flared: Float32Array;
  length: Float32Array;
  width: Float32Array;
  /** 0 at the crown → 1 at the bottom: the order they pop out in. */
  order: Float32Array;
  /** How strongly it flares when pricking (the front, where the biter is, most). */
  front: Float32Array;
  /** Health fraction under which it is broken (−1: never, until defeat). */
  breakAt: Float32Array;
  /** Length left as a stub once broken (0: snapped off entirely). */
  stub: Float32Array;
  tint: Float32Array;
  /** Where the areole moves under the sag morph. */
  sag: Float32Array;
}

/** Health thresholds at which batches of spines snap off. */
const BREAK_STAGES = [0.88, 0.76, 0.64, 0.52, 0.4, 0.28, 0.16] as const;

function buildSpines(): SpineSet {
  const rng = new Random(2024);
  type Spec = { p: Vector3; n: Vector3; rest: Quaternion; flared: Quaternion; length: number; width: number; order: number; front: number; score: number; notch: number; central: boolean; tint: Color; sag: Vector3 };
  const specs: Spec[] = [];
  const basis = new Matrix4();
  const orient = (dir: Vector3, bendTowards: Vector3) => {
    const y = dir.clone().normalize();
    const x = bendTowards.clone().addScaledVector(y, -bendTowards.dot(y));
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(y, -y.x);
    x.normalize();
    const z = new Vector3().crossVectors(x, y);
    return new Quaternion().setFromRotationMatrix(basis.makeBasis(x, y, z));
  };
  for (const ar of areoles()) {
    const { normal: N, around: T, down: D } = ar;
    const near = 1 - smoothstep(1.0, 1.4, ar.face);
    const shorten = 1 - 0.45 * near;
    const crown = ar.alpha < 0.45 ? 1.12 : 1;
    const notch = NOTCHES.findIndex((_, k) => notchRadius(k, ar.phi, ar.alpha) < 1.15);
    const sag = sagDelta(ar.phi, ar.alpha, new Vector3());
    const order = (ar.alpha - 0.3) / 2 + rng.range(-0.03, 0.03);
    const front = 0.55 + 0.45 * Math.max(0, Math.cos(ar.phi));
    const exposure = 0.55 * Math.max(0, Math.cos(ar.phi)) + 0.2 * Math.max(0, Math.sin(ar.phi)) + 0.15 * (1 - ar.alpha / 2.3);
    const base = ar.point.clone().addScaledVector(N, 0.001);
    const add = (rest: Vector3, flared: Vector3, bend: Vector3, length: number, width: number, central: boolean) => {
      const tint = central ? new Color(1, rng.range(0.86, 0.93), rng.range(0.66, 0.78)) : new Color(1, rng.range(0.93, 1), rng.range(0.8, 0.95));
      specs.push({
        p: base,
        n: N,
        rest: orient(rest, bend),
        flared: orient(flared, bend),
        length,
        width,
        order,
        front,
        score: exposure + rng.range(0, 0.55),
        notch,
        central,
        tint,
        sag,
      });
    };
    // Radials: a star of 8 lying fairly flat over the skin, reaching across the grooves.
    const twist = rng.range(0, 1);
    for (let i = 0; i < 8; i++) {
      const theta = ((i + 0.5 + twist + rng.range(-0.15, 0.15)) / 8) * Math.PI * 2;
      const planar = T.clone().multiplyScalar(Math.cos(theta)).addScaledVector(D, Math.sin(theta));
      const rest = planar.clone().multiplyScalar(Math.cos(0.42)).addScaledVector(N, Math.sin(0.42));
      const flared = planar.clone().multiplyScalar(Math.cos(1.05)).addScaledVector(N, Math.sin(1.05));
      add(rest, flared, N.clone().negate(), 0.086 * rng.range(0.85, 1.15) * shorten * crown, 0.0068, false);
    }
    // Centrals: 1–3 stout ones (3 on the crown), curving down, up or sideways.
    if (near < 0.5) {
      const count = ar.alpha < 0.6 ? 3 : rng.next() < 0.3 ? 1 : rng.next() < 0.75 ? 2 : 3;
      const length = () => 0.13 * rng.range(0.9, 1.12) * shorten;
      add(N.clone().addScaledVector(D, 0.6), N.clone().addScaledVector(D, 0.12), D, length(), 0.0118, true);
      if (count > 1) add(N.clone().addScaledVector(D, -0.5).addScaledVector(T, 0.2), N.clone().addScaledVector(D, -0.1), D.clone().negate(), length(), 0.0118, true);
      if (count > 2) {
        const side = rng.next() < 0.5 ? -1 : 1;
        add(N.clone().addScaledVector(T, 0.55 * side), N.clone().addScaledVector(T, 0.12 * side), T.clone().multiplyScalar(side), length(), 0.0112, true);
      }
    }
  }

  // Who breaks when: the spines over a bite go with it; the rest snap off in
  // batches, the most exposed (front, top, camera side) first. Some survive.
  const others = specs.filter((s) => s.notch < 0).sort((a, b) => b.score - a.score);
  const breakable = Math.floor(others.length * 0.82);
  const breakAt = new Map<Spec, number>();
  others.forEach((s, rank) => breakAt.set(s, rank < breakable ? BREAK_STAGES[Math.min(BREAK_STAGES.length - 1, Math.floor((rank / breakable) * BREAK_STAGES.length))]! : -1));
  for (const s of specs) if (s.notch >= 0) breakAt.set(s, NOTCHES[s.notch]!.at + 0.005);

  const n = specs.length;
  const set: SpineSet = {
    count: n,
    pos: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    rest: new Float32Array(n * 4),
    flared: new Float32Array(n * 4),
    length: new Float32Array(n),
    width: new Float32Array(n),
    order: new Float32Array(n),
    front: new Float32Array(n),
    breakAt: new Float32Array(n),
    stub: new Float32Array(n),
    tint: new Float32Array(n * 3),
    sag: new Float32Array(n * 3),
  };
  specs.forEach((s, i) => {
    set.pos.set([s.p.x, s.p.y, s.p.z], i * 3);
    set.normal.set([s.n.x, s.n.y, s.n.z], i * 3);
    set.rest.set([s.rest.x, s.rest.y, s.rest.z, s.rest.w], i * 4);
    set.flared.set([s.flared.x, s.flared.y, s.flared.z, s.flared.w], i * 4);
    set.length[i] = s.length;
    set.width[i] = s.width;
    set.order[i] = Math.max(0, Math.min(1, s.order));
    set.front[i] = s.front;
    set.breakAt[i] = breakAt.get(s)!;
    set.stub[i] = rng.next() < (s.central ? 0.6 : 0.4) ? rng.range(0.26, 0.42) : 0;
    set.tint.set([s.tint.r, s.tint.g, s.tint.b], i * 3);
    set.sag.set([s.sag.x, s.sag.y, s.sag.z], i * 3);
  });
  return set;
}

// --- Soil, glint, shared assets ---------------------------------------------------------------

function buildSoil(): BufferGeometry {
  const b = new PartBuilder();
  b.add(soilMoundGeometry({ seed: 61, radius: 0.68 }));
  const rng = new Random(29);
  const spots = [
    [-0.6, 0.32, 0.062],
    [0.5, 0.5, 0.05],
    [0.64, -0.22, 0.058],
    [-0.22, -0.64, 0.045],
    [-0.62, -0.3, 0.05],
    [0.12, 0.68, 0.042],
  ] as const;
  spots.forEach(([x, z, s], i) => {
    b.add(rockGeometry(rng.int(1, 6)), {
      matrix: new Matrix4().compose(
        new Vector3(x, 0.026, z),
        new Quaternion().setFromAxisAngle(Y_AXIS, rng.range(0, 6)),
        new Vector3(s, s * 0.72, s * rng.range(0.85, 1.15)),
      ),
      color: C.pebbles[i % C.pebbles.length],
    });
  });
  return b.build();
}

let glintTexture: DataTexture | null = null;

/** A four-pointed sparkle with thin diagonal rays (white; tinted by the sprite). */
function glintMap(size = 64): DataTexture {
  if (glintTexture) return glintTexture;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      const d = Math.hypot(dx, dy);
      const arms = Math.exp(-((ay / (0.09 * (1 - ax) + 0.01)) ** 2)) * Math.max(0, 1 - ax) ** 1.5 + Math.exp(-((ax / (0.09 * (1 - ay) + 0.01)) ** 2)) * Math.max(0, 1 - ay) ** 1.5;
      const diag = Math.exp(-(((ax - ay) / 0.05) ** 2)) * Math.max(0, 1 - d * 1.4) ** 2 * 0.6;
      const core = Math.exp(-((d / 0.22) ** 2));
      const v = Math.round(Math.min(1, arms + diag + core) * 255);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = v;
    }
  }
  glintTexture = new DataTexture(data, size, size, RGBAFormat);
  glintTexture.magFilter = LinearFilter;
  glintTexture.minFilter = LinearFilter;
  glintTexture.generateMipmaps = false;
  glintTexture.needsUpdate = true;
  return glintTexture;
}

/** A cartoon material whose green parts dry out to olive straw as `wilt` rises (cream wool, flesh and cheeks keep their colour). */
type DryingMaterial = MeshToonMaterial & { readonly wilt: { value: number } };

function dryingCartoon(rim: number): DryingMaterial {
  const material = cartoon({ vertexColors: true, rim });
  const wilt = { value: 0 };
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    shader.uniforms.uWilt = wilt;
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uWilt;").replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      {
        vec3 c = diffuseColor.rgb;
        float green = clamp((c.g - max(c.r, c.b)) * 7.0, 0.0, 1.0);
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        vec3 straw = vec3(l * 1.45 + 0.012, l * 1.17 + 0.008, l * 0.42);
        diffuseColor.rgb = mix(c, straw, uWilt * green);
      }`,
    );
  };
  material.customProgramCacheKey = () => "cartoon-v1|none|thorn-drying-v1";
  return Object.assign(material, { wilt });
}

const MATERIALS = {
  body: () => dryingCartoon(0.42),
  wool: () => cartoon({ vertexColors: true, rim: 0.28 }),
  spines: () => {
    const m = cartoon({ vertexColors: true, rim: 0.55 });
    m.emissive.copy(SPINE_GLOW);
    return m;
  },
  soil: () => cartoon({ vertexColors: true, rim: 0.1 }),
};

interface SharedAssets {
  body: BufferGeometry;
  face: BufferGeometry;
  crown: BufferGeometry;
  soil: BufferGeometry;
  needle: BufferGeometry;
  spines: SpineSet;
  eyes: CartoonEyes;
  materials: { body: DryingMaterial; wool: MeshToonMaterial; spines: MeshToonMaterial; soil: MeshToonMaterial };
}

let shared: SharedAssets | null = null;

/** Eye centres in the eye frame (x towards the face, z across it). */
function eyeCenters(): Vector3[] {
  const centers = [-1, 1].map((side) => {
    const phi = FACE_AZ + side * EYE_DELTA;
    const p = surfacePoint(phi, EYE_ALPHA, new Vector3());
    const n = normalOf(surfacePoint, phi, EYE_ALPHA, new Vector3());
    return p.addScaledVector(n, -EYE_RADIUS * 0.35).applyAxisAngle(Y_AXIS, FACE_AZ);
  });
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  centers.forEach((c) => c.set(x, y, c.z));
  return centers;
}

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = { body: MATERIALS.body(), wool: MATERIALS.wool(), spines: MATERIALS.spines(), soil: MATERIALS.soil() };
  const n = normalOf(surfacePoint, FACE_AZ, EYE_ALPHA, new Vector3());
  const faceAngle = Math.atan2(n.y, Math.hypot(n.x, n.z));
  const eyes = new CartoonEyes({ centers: eyeCenters(), radius: EYE_RADIUS, faceAngle, lid: C.lid, lash: C.lash, iris: C.iris }, materials.body);
  shared = {
    body: buildBody(),
    face: buildFace(eyes),
    crown: buildCrown(),
    soil: buildSoil(),
    needle: needleGeometry(),
    spines: buildSpines(),
    eyes,
    materials,
  };
  return shared;
}

// --- Model ---------------------------------------------------------------------------

/** Glances, in model space: down the lane, the player, the sky, its own soil, along the row. */
const LOOKS: readonly Vector3[] = [
  new Vector3(1, 0.1, 0.15),
  new Vector3(1, 0.1, 0.15),
  new Vector3(0.3, 0.6, 1),
  new Vector3(0.5, 1, 0.55),
  new Vector3(0.75, -0.45, 0.55),
  new Vector3(0.75, 0.15, -0.65),
];

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.9, happy: 0.4, focused: 0.68, surprised: 1, hurt: 0.06 };
/** Roughly where the eyes are in model space (for gazing at a threat). */
const HEAD = surfacePoint(FACE_AZ, EYE_ALPHA, new Vector3());
const DEBRIS = 12;
const GRAVITY = 7.5;
const FLOOR = 0.03;
/** When the spines start popping out during planting (seconds). */
const SPINE_POP = 0.78;

/** A falling-over curve: accelerate down, then two small bounces. */
function topple(t: number): number {
  if (t < 0.6) return (t / 0.6) ** 2;
  if (t < 0.85) {
    const u = (t - 0.725) / 0.125;
    return 1 - 0.08 * (1 - u * u);
  }
  const u = (t - 0.925) / 0.075;
  return 1 - 0.02 * (1 - u * u);
}

/** A broken-off spine tumbling to the lawn (root space). */
interface Debris {
  slot: number;
  p: Vector3;
  q: Quaternion;
  s: Vector3;
  v: Vector3;
  spin: Vector3;
  age: number;
  bounced: boolean;
}

const _look = new Vector3();
const _m = new Matrix4();
const _m2 = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();
const _s = new Vector3();
const _e = new Euler();
const _col = new Color();
const _flash = new Color();

/** Writes a translation · rotation · scale matrix (as Matrix4.compose) straight into an instance buffer. */
function writeMatrix(te: Float32Array, o: number, px: number, py: number, pz: number, x: number, y: number, z: number, w: number, sx: number, sy: number, sz: number): void {
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  te[o] = (1 - (yy + zz)) * sx;
  te[o + 1] = (xy + wz) * sx;
  te[o + 2] = (xz - wy) * sx;
  te[o + 3] = 0;
  te[o + 4] = (xy - wz) * sy;
  te[o + 5] = (1 - (xx + zz)) * sy;
  te[o + 6] = (yz + wx) * sy;
  te[o + 7] = 0;
  te[o + 8] = (xz + wy) * sz;
  te[o + 9] = (yz - wx) * sz;
  te[o + 10] = (1 - (xx + yy)) * sz;
  te[o + 11] = 0;
  te[o + 12] = px;
  te[o + 13] = py;
  te[o + 14] = pz;
  te[o + 15] = 1;
}

export class ThornBastionModel extends PlantModelBase {
  private readonly soil: Mesh;
  /** Lean, sway and topple (pivots at the base). */
  private readonly tilt = new Group();
  /** Breathing, bracing and squash (scales about the base). */
  private readonly squashPivot = new Group();
  /** Turns the face towards a threat. */
  private readonly turn = new Group();
  /** Rising out of the soil while planting. */
  private readonly inner = new Group();
  private readonly body: Mesh;
  private readonly face: Mesh;
  private readonly crownPivot = new Group();
  private readonly crown: Mesh;
  private readonly spines: InstancedMesh;
  private readonly eyes: CartoonEyes;
  private readonly eyeFrame = new Group();
  private readonly glint: Sprite;
  private readonly glintMaterial: SpriteMaterial;
  private readonly broken: Uint8Array;
  private breakVersion = 0;
  private drawn = { flare: Number.NaN, sag: Number.NaN, breaks: -1, still: false };
  private matricesDirty = true;
  private readonly debris: Debris[] = [];
  private readonly innerRel = new Matrix4();
  private readonly innerRelInv = new Matrix4();
  private readonly notchLevel = NOTCHES.map(() => 0);
  private readonly faceWeights = EXPRESSIONS.map(() => 0);
  private readonly flareSpring = new Spring(240, 10);
  private alertLevel = 0;
  private bristle = 0;
  private turnAngle = 0;
  private smugTime = -1;
  private proudTime = -1;
  private nextProud = 5 + Math.random() * 6;
  private nextLook = 1.5;
  private eyesAwake = true;
  private hurtFlash = 0;
  private snapping = false;
  /** Per-plant material copies, made the first time this plant is hurt. */
  private own: { body: DryingMaterial; wool: MeshToonMaterial; spines: MeshToonMaterial } | null = null;

  constructor() {
    super();
    this.growDuration = GROW_SECONDS;
    this.deathDuration = 1.6;
    const a = assets();
    this.root.name = "thorn-bastion";

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    this.body = new Mesh(a.body, a.materials.body);
    this.body.name = "body";
    this.body.castShadow = true;
    this.body.receiveShadow = true;

    this.face = new Mesh(a.face, a.materials.wool);
    this.face.name = "face";

    this.crown = new Mesh(a.crown, a.materials.wool);
    this.crown.name = "crown";
    this.crown.position.y = -CROWN_Y;
    this.crownPivot.position.y = CROWN_Y;
    this.crownPivot.add(this.crown);

    // Spines: one instanced draw. The last few instances are free slots for broken-off pieces.
    const spineCount = a.spines.count;
    this.spines = new InstancedMesh(a.needle, a.materials.spines, spineCount + DEBRIS);
    this.spines.name = "spines";
    this.spines.instanceMatrix.setUsage(DynamicDrawUsage);
    this.spines.frustumCulled = false;
    this.spines.castShadow = false;
    this.spines.receiveShadow = true;
    for (let i = 0; i < spineCount + DEBRIS; i++) this.spines.setColorAt(i, WHITE);
    // Instances start as identity matrices: hide the free debris slots.
    for (let slot = spineCount; slot < spineCount + DEBRIS; slot++) this.clearSlot(slot);
    this.broken = new Uint8Array(spineCount);
    this.paintSpines();

    this.eyes = CartoonEyes.from(a.eyes, a.materials.body);
    this.eyeFrame.name = "eyes";
    this.eyeFrame.rotation.y = -FACE_AZ;
    this.eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);

    // Bites land on the front rib crest; the bits fly from there.
    const front = new Object3D();
    front.name = "bite-point";
    surfacePoint(0, BITE_ALPHA, front.position);
    front.position.x += 0.01;
    this.muzzleMarker = front;

    this.glintMaterial = new SpriteMaterial({
      map: glintMap(),
      color: 0xffe68a,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.glint = new Sprite(this.glintMaterial);
    this.glint.name = "glint";
    this.glint.position.copy(front.position).add(new Vector3(0.12, 0.1, 0.24));
    this.glint.renderOrder = 6;
    this.glint.visible = false;

    this.inner.add(this.body, this.face, this.crownPivot, this.spines, this.eyeFrame);
    this.turn.add(this.inner);
    this.squashPivot.add(this.turn, front);
    this.tilt.add(this.squashPivot);
    this.content.add(this.soil, this.tilt, this.glint);
    this.lookAt(LOOKS[2]!);
    this.settle();
  }

  /** Spines still standing (not snapped off), for tests and tuning. */
  get intactSpines(): number {
    let n = 0;
    for (let i = 0; i < this.broken.length; i++) if (!this.broken[i]) n++;
    return n;
  }

  /** Total spines on a healthy plant. */
  get spineCount(): number {
    return this.broken.length;
  }

  /** Broken-off pieces still flying or lying on the lawn. */
  get looseSpines(): number {
    return this.debris.length;
  }

  override get isAnimating(): boolean {
    return super.isAnimating || this.debris.length > 0 || this.proudTime >= 0 || this.smugTime >= 0 || this.notchLevel.some((l, k) => l < this.notchTarget(k));
  }

  lookAt(direction: Vector3): void {
    this.eyes.lookAt(_look.copy(direction).applyAxisAngle(Y_AXIS, FACE_AZ - this.turnAngle));
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterials();
    const s = assets().spines;
    const fresh: number[] = [];
    let changed = false;
    for (let i = 0; i < s.count; i++) {
      const b = s.breakAt[i]! > this.health ? 1 : 0;
      if (b === this.broken[i]) continue;
      this.broken[i] = b;
      changed = true;
      if (b) fresh.push(i);
    }
    if (!changed) return;
    this.breakVersion++;
    this.paintSpines();
    // A few of the freshly snapped spines fly off; the most exposed ones, so it shows.
    if (!this.dying && fresh.length > 0) {
      fresh.sort((x, y) => s.front[y]! - s.front[x]! + (s.length[y]! - s.length[x]!) * 4);
      const n = Math.min(3, fresh.length);
      for (let j = 0; j < n; j++) this.launch(fresh[Math.floor((j / n) * Math.min(fresh.length, 12))]!, true);
    }
  }

  private notchTarget(k: number): number {
    return this.health <= NOTCHES[k]!.at ? 1 : 0;
  }

  protected override onPoke(): void {
    this.eyes.blink();
    this.lookAt(LOOKS[2]!);
    this.nextLook = 1.6;
    // "Hmph." Chin up, chest out.
    this.proudTime = 0;
    this.flareSpring.impulse(3);
  }

  protected override onAlert(): void {
    // Spotted something: a hard double take, and the spines stand up.
    this.eyes.blink(true);
    this.flareSpring.impulse(3.5);
  }

  protected override onHurt(): void {
    this.ownMaterials();
    this.hurtFlash = 1;
    this.eyes.blink();
    this.proudTime = -1;
  }

  protected override onPrick(): void {
    this.ownMaterials();
    this.flareSpring.impulse(7);
    this.smugTime = 0;
    this.proudTime = -1;
  }

  protected override onDie(): void {
    this.ownMaterials();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
    this.flareSpring.impulse(6);
    this.smugTime = this.proudTime = -1;
    // A last shower of spines.
    const s = assets().spines;
    const standing: number[] = [];
    for (let i = 0; i < s.count; i++) if (!this.broken[i]) standing.push(i);
    standing.sort((x, y) => s.front[y]! - s.front[x]!);
    for (let j = 0; j < Math.min(6, standing.length); j++) this.launch(standing[Math.floor((j / 6) * Math.min(standing.length, 40))]!, false);
  }

  /** A still pose: snaps every eased value, clears flying debris, never starts a blink or a chin-up halfway. */
  override settle(): void {
    this.snapping = true;
    this.smugTime = this.proudTime = -1;
    this.hurtFlash = 0;
    this.flareSpring.value = this.flareSpring.velocity = 0;
    for (const d of this.debris) this.clearSlot(d.slot);
    this.debris.length = 0;
    super.settle();
    this.snapping = false;
  }

  protected override onSettle(): void {
    // pose() has already set the lids for the current mood; snap to them.
    this.eyes.settle();
  }

  private ownMaterials(): void {
    if (this.own) return;
    const a = assets();
    const own = { body: MATERIALS.body(), wool: MATERIALS.wool(), spines: MATERIALS.spines() };
    const swap = new Map<Material, Material>([
      [a.materials.body, own.body],
      [a.materials.wool, own.wool],
      [a.materials.spines, own.spines],
    ]);
    this.content.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const replacement = swap.get(mesh.material as Material);
      if (replacement) mesh.material = replacement;
    });
    this.own = own;
  }

  /** Per-instance colours: golden variations, and broken stubs gone dark and dry. */
  private paintSpines(): void {
    const s = assets().spines;
    for (let i = 0; i < s.count; i++) {
      _col.setRGB(s.tint[i * 3]!, s.tint[i * 3 + 1]!, s.tint[i * 3 + 2]!);
      if (this.broken[i]) _col.multiplyScalar(0.72).multiply(_flash.setRGB(1, 0.82, 0.6));
      this.spines.setColorAt(i, _col);
    }
    this.spines.instanceColor!.needsUpdate = true;
  }

  /** Hides an instance: scaled to nothing (kept a valid affine matrix, so bounds stay finite). */
  private clearSlot(slot: number, x = 0, y = 0.4, z = 0): void {
    const te = this.spines.instanceMatrix.array as Float32Array;
    te.fill(0, slot * 16, slot * 16 + 16);
    te[slot * 16 + 12] = x;
    te[slot * 16 + 13] = y;
    te[slot * 16 + 14] = z;
    te[slot * 16 + 15] = 1;
    this.matricesDirty = true;
  }

  private refreshInnerRel(): boolean {
    this.inner.updateWorldMatrix(true, false);
    _m.copy(this.root.matrixWorld).invert();
    this.innerRel.multiplyMatrices(_m, this.inner.matrixWorld);
    if (Math.abs(this.innerRel.determinant()) < 1e-9) return false;
    this.innerRelInv.copy(this.innerRel).invert();
    return true;
  }

  /** Spine `i` (or the part of it that snapped) flies off: tumbling, bouncing, then gone. */
  private launch(i: number, snapped: boolean): void {
    if (!this.refreshInnerRel()) return;
    const s = assets().spines;
    let slot = assets().spines.count;
    const used = new Set(this.debris.map((d) => d.slot));
    while (used.has(slot) && slot < s.count + DEBRIS) slot++;
    if (slot >= s.count + DEBRIS) {
      const oldest = this.debris.shift()!;
      slot = oldest.slot;
    }
    const keep = snapped ? s.stub[i]! : 0;
    _q.set(s.rest[i * 4]!, s.rest[i * 4 + 1]!, s.rest[i * 4 + 2]!, s.rest[i * 4 + 3]!);
    const length = s.length[i]!;
    const p = new Vector3(s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!).add(_v.set(0, length * keep, 0).applyQuaternion(_q));
    _m2.compose(p, _q, _s.set(s.width[i]!, length * (1 - keep), s.width[i]!)).premultiply(this.innerRel);
    const d: Debris = { slot, p: new Vector3(), q: new Quaternion(), s: new Vector3(), v: new Vector3(), spin: new Vector3(), age: 0, bounced: false };
    _m2.decompose(d.p, d.q, d.s);
    const out = _v.set(s.normal[i * 3]!, s.normal[i * 3 + 1]!, s.normal[i * 3 + 2]!).transformDirection(this.innerRel);
    d.v.copy(out).multiplyScalar(0.8 + Math.random() * 0.7).add(new Vector3((Math.random() - 0.5) * 0.5, 1.7 + Math.random() * 0.9, 0.25 + Math.random() * 0.4));
    d.spin.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 24);
    _col.setRGB(s.tint[i * 3]!, s.tint[i * 3 + 1]!, s.tint[i * 3 + 2]!);
    this.spines.setColorAt(slot, _col);
    this.spines.instanceColor!.needsUpdate = true;
    this.debris.push(d);
  }

  private updateDebris(dt: number): void {
    if (this.debris.length === 0) return;
    if (!this.refreshInnerRel()) return;
    const te = this.spines.instanceMatrix.array as Float32Array;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.age += dt;
      const resting = d.bounced && d.v.lengthSq() < 0.01;
      if (!resting) {
        d.v.y -= GRAVITY * dt;
        d.p.addScaledVector(d.v, dt);
        d.q.multiply(_q.setFromEuler(_e.set(d.spin.x * dt, d.spin.y * dt, d.spin.z * dt)));
        if (d.p.y < FLOOR) {
          d.p.y = FLOOR;
          if (!d.bounced) {
            d.bounced = true;
            d.v.set(d.v.x * 0.35, Math.abs(d.v.y) * 0.25, d.v.z * 0.35);
            d.spin.multiplyScalar(0.25);
          } else {
            d.v.set(0, 0, 0);
          }
        }
      }
      const fade = window01(d.age, 1.4, 0.4);
      _m.compose(d.p, d.q, _s.copy(d.s).multiplyScalar(Math.max(0, 1 - fade))).premultiply(this.innerRelInv);
      te.set(_m.elements, d.slot * 16);
      if (fade >= 1) {
        this.clearSlot(d.slot);
        this.debris.splice(i, 1);
      }
    }
    this.matricesDirty = true;
  }

  /** Poses every spine: popping out while planting, flaring, sagging with the globe, broken, dropping on defeat. */
  private drawSpines(flare: number, sag: number, grow: number, death: number): void {
    const s = assets().spines;
    const growing = Number.isFinite(grow);
    const still = !growing && death === 0;
    const d = this.drawn;
    if (still && d.still && d.breaks === this.breakVersion && Math.abs(flare - d.flare) < 0.003 && Math.abs(sag - d.sag) < 0.003) return;
    d.flare = flare;
    d.sag = sag;
    d.breaks = this.breakVersion;
    d.still = still;
    const te = this.spines.instanceMatrix.array as Float32Array;
    for (let i = 0; i < s.count; i++) {
      let scale = 1;
      if (growing) scale = easeOutBack(window01(grow, SPINE_POP + s.order[i]! * 0.42, 0.2), 2.4);
      if (death > 0) scale *= 1 - window01(death, 0.3 + s.order[i]! * 0.3, 0.16);
      const keep = this.broken[i] ? s.stub[i]! : 1;
      if (scale <= 1e-3 || keep <= 0) {
        this.clearSlot(i, s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!);
        continue;
      }
      const f = flare * s.front[i]!;
      const o = i * 4;
      let qx = s.rest[o]! + (s.flared[o]! - s.rest[o]!) * f;
      let qy = s.rest[o + 1]! + (s.flared[o + 1]! - s.rest[o + 1]!) * f;
      let qz = s.rest[o + 2]! + (s.flared[o + 2]! - s.rest[o + 2]!) * f;
      let qw = s.rest[o + 3]! + (s.flared[o + 3]! - s.rest[o + 3]!) * f;
      const inv = 1 / Math.hypot(qx, qy, qz, qw);
      qx *= inv;
      qy *= inv;
      qz *= inv;
      qw *= inv;
      const length = s.length[i]! * keep * scale * (1 + 0.24 * f);
      const width = s.width[i]! * Math.min(1, scale * 1.4) * (1 + 0.12 * f);
      const p = i * 3;
      writeMatrix(
        te,
        i * 16,
        s.pos[p]! + s.sag[p]! * sag,
        s.pos[p + 1]! + s.sag[p + 1]! * sag,
        s.pos[p + 2]! + s.sag[p + 2]! * sag,
        qx,
        qy,
        qz,
        qw,
        width,
        length,
        width,
      );
    }
    this.matricesDirty = true;
  }

  protected pose(f: PlantFrame): void {
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;
    const d = f.death;
    const dt = f.dt;
    const snap = this.snapping;
    const ease = (current: number, target: number, rate: number) => (snap ? target : damp(current, target, rate, dt));

    // Defeat: a shocked shudder (spines flaring), it topples over backwards,
    // deflates and crumbles, then sinks into the soil.
    const shock = d > 0 ? 1 - window01(d, 0.05, 0.22) : 0;
    const fall = d > 0 ? topple(window01(d, 0.1, 0.36)) : 0;
    const deflate = easeInOutSine(window01(d, 0.32, 0.42));
    const sink = Math.pow(window01(d, 0.55, 0.45), 2);
    const wilt = Math.max(f.wilt, deflate);
    const shudder = d > 0 ? Math.sin(t * 60) * 0.05 * shock : 0;

    // Planting: the soil heaps up, a narrow bud rises out of it and swells
    // round, the spines pop out from the crown down, then the flowers open.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.25), 2.2) : 1;
    const rise = growing ? easeOutBack(window01(g, 0.08, 0.45), 1.4) : 1;
    const round = growing ? easeOutElastic(window01(g, 0.36, 0.75), 1) : 1;
    const crownT = growing ? easeOutBack(window01(g, 0.8, 0.3), 2) : 1;
    const bloom = growing ? easeOutBack(window01(g, 1.2, 0.42), 1.8) : 1;
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));

    // Moments: a proud chin-up now and then, and a smug little smirk after pricking a biter.
    const threat = this.threat;
    if (m > 0 && d === 0 && !growing && !threat && f.wilt < 0.6 && this.smugTime < 0 && !snap) {
      this.nextProud -= dt;
      if (this.nextProud <= 0 && this.proudTime < 0) {
        this.proudTime = 0;
        this.nextProud = 7 + Math.random() * 7;
      }
    }
    let proud = 0;
    if (this.proudTime >= 0) {
      this.proudTime += dt;
      proud = Math.sin(Math.PI * Math.min(1, this.proudTime / 2.4));
      if (this.proudTime >= 2.4 || threat || d > 0) this.proudTime = -1;
    }
    let smug = 0;
    if (this.smugTime >= 0) {
      this.smugTime += dt;
      smug = smoothstep(0.12, 0.3, this.smugTime) * (1 - smoothstep(1.0, 1.5, this.smugTime));
      if (this.smugTime >= 1.5 || d > 0) this.smugTime = -1;
    }

    // Spines: bristle on alert, flare sharply on a prick (with a springy twang), flare once more in shock.
    this.alertLevel = ease(this.alertLevel, f.alert && d === 0 ? 1 : 0, 5);
    this.bristle = ease(this.bristle, f.alert && d === 0 ? 0.3 : 0, 4);
    const twang = dt > 0 ? this.flareSpring.update(dt) : this.flareSpring.value;
    const prick = f.prick > 0 ? Math.sqrt(f.prick) : 0;
    let flare = Math.max(this.bristle, prick) + twang * 0.25 + 0.9 * shock + 0.12 * proud;
    if (growing) flare += 0.45 * window01(g, SPINE_POP, 0.3) * (1 - window01(g, SPINE_POP + 0.45, 0.45));
    flare = Math.max(-0.25, Math.min(1.35, flare));

    // Turn the face towards a threat, lean into it, brace.
    this.turnAngle = ease(this.turnAngle, threat && d === 0 ? 0.32 : 0, 3.5);
    this.turn.rotation.y = this.turnAngle + Math.sin(t * 0.45) * 0.025 * m + shudder;
    const chin = 0.1 * proud + 0.05 * smug;
    const lean = -0.05 * this.alertLevel + f.flinch * 0.1 + 0.05 * f.wilt;
    this.tilt.rotation.z = Math.sin(t * 0.9) * 0.014 * m + lean + chin * Math.cos(FACE_AZ) + f.wobble * 0.08 + 0.95 * fall + shudder;
    this.tilt.rotation.x = Math.sin(t * 0.7 + 1.3) * 0.012 * m - chin * Math.sin(FACE_AZ) + f.wobble * 0.05 + 0.04 * f.wilt + 0.25 * fall;

    // Breathing, squash, bracing and puffing up, sagging as it dries, deflating on defeat.
    const breath = Math.sin(t * 1.35) * m * (1 - 0.5 * f.wilt);
    const squash = f.squash * 0.07;
    const puff = 0.05 * prick + 0.03 * proud + 0.02 * this.alertLevel;
    const grow = growing ? 0.55 + 0.45 * Math.min(1, rise) : 1;
    const xz = (0.8 + 0.2 * round) * (1 + 0.016 * breath + squash * 0.8 + 0.025 * this.alertLevel + puff + 0.035 * f.wilt + 0.18 * deflate) * grow;
    const y = (1.15 - 0.15 * round) * (1 - 0.012 * breath - squash - 0.025 * this.alertLevel + puff * 0.6 + 0.02 * proud - 0.06 * f.wilt - 0.5 * deflate) * grow;
    this.squashPivot.scale.set(Math.max(1e-3, xz), Math.max(1e-3, y), Math.max(1e-3, xz));
    this.inner.position.y = growing ? -0.95 * (1 - rise) : 0;

    // Sinking away at the end of the defeat animation.
    this.content.position.set(-0.16 * fall, -0.5 * sink, 0);
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.55 * sink));

    // Body morphs: the sag, then each bite, chomped in quickly.
    const sag = Math.max(0.9 * smoothstep(0.1, 1, f.wilt), deflate);
    const body = this.body.morphTargetInfluences!;
    body[0] = sag;
    for (let k = 0; k < NOTCHES.length; k++) {
      const target = this.notchTarget(k);
      const level = this.notchLevel[k]!;
      this.notchLevel[k] = snap || target < level ? target : Math.min(target, level + dt * 6);
      body[k + 1] = Math.max(easeOutBack(this.notchLevel[k]!, 2.6), 0.9 * deflate);
    }

    // Crown: wool pops on, flowers open; it sinks with the globe, goes ragged, flowers wither.
    this.crownPivot.position.y = CROWN_Y - 0.075 * sag;
    this.crownPivot.scale.setScalar(Math.max(1e-3, crownT));
    const crown = this.crown.morphTargetInfluences!;
    crown[CROWN.closed] = growing ? 1 - bloom : 0;
    crown[CROWN.dropA] = Math.max(smoothstep(0.24, 0.4, wilt), deflate);
    crown[CROWN.dropB] = Math.max(smoothstep(0.5, 0.64, wilt), deflate);
    crown[CROWN.dropC] = Math.max(smoothstep(0.74, 0.88, wilt), deflate);
    crown[CROWN.ragged] = smoothstep(0.15, 0.85, wilt);

    // Face: stern at rest; angry on alert; a squeeze when bitten, then smug; happy; shocked at the end.
    const hurtNow = f.mood === "hurt" && smug < 0.3 ? 1 : 0;
    const targets: number[] = [];
    targets[EXPRESSION.angry] = d > 0 ? 0 : this.alertLevel * (1 - smug) * (1 - hurtNow);
    targets[EXPRESSION.smug] = d > 0 ? 0 : Math.max(smug, 0.9 * proud);
    targets[EXPRESSION.hurt] = d > 0 ? 0 : Math.max(hurtNow, 0.4 * smoothstep(0.45, 1, f.wilt)) * (1 - smug);
    targets[EXPRESSION.happy] = d > 0 || f.mood !== "happy" ? 0 : 1 - proud;
    targets[EXPRESSION.shock] = d > 0 ? 1 - 0.5 * deflate : f.mood === "surprised" ? 1 : 0;
    const face = this.face.morphTargetInfluences!;
    targets.forEach((target, k) => {
      this.faceWeights[k] = ease(this.faceWeights[k]!, target, 16);
      face[k] = this.faceWeights[k]!;
    });

    // Colour: fresh green fades to dull olive straw; a pale flash when bitten; golden flash on a prick.
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 5);
    if (this.own) {
      this.own.body.wilt.value = 0.9 * smoothstep(0, 0.9, wilt);
      this.own.body.color.copy(WHITE).lerp(WILT.body, wilt);
      const flash = this.hurtFlash * this.hurtFlash * 0.1;
      this.own.body.emissive.setRGB(flash, flash * 0.8, flash * 0.45);
      this.own.wool.color.copy(WHITE).lerp(WILT.wool, wilt);
      this.own.spines.color.copy(WHITE).lerp(WILT.spines, wilt);
      this.own.spines.emissive.copy(SPINE_GLOW).multiplyScalar(1 - 0.6 * wilt).add(_flash.copy(GLINT_GOLD).multiplyScalar(prick * prick * 0.75));
    }

    // The glint: a golden sparkle pops at the bite point.
    this.glint.visible = f.prick > 0.02 && d === 0;
    this.glint.scale.setScalar(1e-3);
    if (this.glint.visible) {
      const age = 1 - f.prick;
      this.glint.scale.setScalar(0.85 * easeOutBack(Math.min(1, age * 6), 2) * (0.5 + 0.5 * f.prick));
      this.glintMaterial.opacity = Math.min(1, f.prick * 1.7);
      this.glintMaterial.rotation = age * 1.6;
    }

    // Eyes: mood sets the lids; tired as it wilts; half-lidded when proud or smug; tracking a threat.
    const awake = (!growing || g > 0.95) && d < 0.62;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && d === 0;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[2]!);
        this.nextLook = 1.8;
      }
    }
    let open = MOOD_OPENNESS[f.mood] * (f.mood === "surprised" ? 1 : 1 - 0.4 * f.wilt);
    open = Math.min(open, 1 - 0.5 * smug, 1 - 0.5 * proud);
    if (d > 0) open = Math.min(1, (1 - deflate) * (1 + 0.2 * shock));
    this.eyes.baseOpenness = awake ? open : 0;
    if (awake && threat && d === 0) {
      this.lookAt(_look.copy(threat).sub(HEAD));
      this.nextLook = 0.8;
    } else if (awake && proud > 0.2) {
      this.lookAt(LOOKS[3]!);
    } else if (awake && m > 0 && d === 0 && !snap) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        const look = LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
        // A wilting plant keeps its eyes down.
        this.lookAt(_look.copy(look).add(_v.set(0, -0.7 * f.wilt, 0)));
        this.nextLook = 2.2 + Math.random() * 3.5;
      }
    }
    this.eyes.update(dt, Math.max(m, f.alert ? 1 : 0));

    // Spines and their flying pieces (one instanced draw).
    this.drawSpines(flare, sag, growing ? g : Number.POSITIVE_INFINITY, d);
    if (snap) {
      for (const piece of this.debris) this.clearSlot(piece.slot);
      this.debris.length = 0;
    } else {
      this.updateDebris(dt);
    }
    if (this.matricesDirty) {
      this.spines.instanceMatrix.clearUpdateRanges();
      this.spines.instanceMatrix.needsUpdate = true;
      this.matricesDirty = false;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.eyes.pupils.removeFromParent();
    this.debris.length = 0;
    this.spines.dispose();
    this.glintMaterial.dispose();
    if (this.own) {
      this.own.body.dispose();
      this.own.wool.dispose();
      this.own.spines.dispose();
    }
  }
}

export const THORN_BASTION: PlantSpecies = {
  id: "thorn-bastion",
  name: "Thorn Bastion",
  blurb: "A stubborn golden barrel cactus that holds the line: every zombie that bites it gets a mouthful of spines.",
  createModel: () => new ThornBastionModel(),
  fieldScale: FIELD_SCALE,
  combat: {
    maxHealth: 560,
    // The front rib crest at bite height, about 0.87 units ahead of the tile centre.
    front: 0.87,
    reflect: 7,
  },
  seed: { cost: 75, cooldown: 20 },
  hitVolumes: [new Box3(new Vector3(-0.68, 0, -0.68), new Vector3(0.72, 1.0, 0.68))],
  portrait: {
    camera: new Vector3(1.55, 2.05, 2.95),
    target: new Vector3(0.1, 0.55, 0.15),
    fov: 30,
  },
};
