import {
  Bone,
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cartoon } from "../../render/materials.ts";
import { clamp01, easeInOutSine, easeOutBack, easeOutCubic, window01 } from "../../utils/easing.ts";
import { damp } from "../../utils/math.ts";
import { fbm3, smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { soilMoundGeometry } from "../parts/soil.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import { type PlantMood, type PlantSpecies, SWALLOW_PULL } from "../types.ts";

/**
 * DEVOURING PITCHER: a giant pitcher plant (Nepenthes rajah) character.
 *
 * A huge, glossy urn in deep wine-red and burgundy, mottled with greens and
 * freckled with dark spots, sits in the soil inside a rosette of leathery
 * leaves. A thick, ribbed peristome rolls over its rim like a pair of lips,
 * with a fringe of little tooth-like ridges on the inner edge; a wide,
 * vaulted lid on a hinge caps it like a hat; a springy tendril curls up from
 * the rosette into its back. Two big eyes sit on its shoulders, under the
 * rim: the opening is the mouth, with a glossy nectar "tongue" inside.
 *
 * Personality: a bottomless appetite with manners to match. It licks its
 * lips, bobs its lid, peeks down the lane and drools when a small zombie
 * wanders close. Then it springs out on its tendril, dives mouth-first over
 * the zombie, slurps it up and slams the lid. Back home it munches (lid
 * chomping, cheeks bulging, lumps sliding down to the belly), then sits there
 * swollen, sloshing and drowsy while it digests: the lid rattles like a pot
 * on the boil, bubbles burble out and little "Z"s float up. Nothing can
 * bother it now (and it can't fight back). At the end: a gigantic BURP, a
 * green puff, and a leftover sock or button pops out. Then it's hungry again.
 *
 * Damage is never shown as numbers: the rim chips, the lid tears and droops,
 * brown blemishes spread, the colour fades and the skin wrinkles, the
 * leaves brown from the tips. Defeat: it slumps, deflates and keels over
 * into the soil.
 *
 * Draw calls: soil, the plant (one skinned mesh: urn, peristome, teeth,
 * throat, lid, tongue, drool, brows, eye whites, tendril and leaves), pupils
 * and eyelids. While digesting add the bubbles; while burping the puff and
 * the leftover.
 */

const C = {
  bodyDeep: 0x34061a,
  body: 0x6a0d27,
  bodyTop: 0x8c1733,
  tummy: 0xa82a47,
  mottle: 0x5f8a32,
  mottleDeep: 0x3c6426,
  freckle: 0x36061a,
  vein: 0x55091f,
  cheek: 0xff6f8a,
  rim: 0xa8182f,
  rimLight: 0xe8505f,
  rimDark: 0x4a0715,
  rimBack: 0x5e0c22,
  tooth: 0xfff1e2,
  toothBase: 0xe3818a,
  throatTop: 0xe7a1a8,
  throat: 0x6a1026,
  throatDeep: 0x220409,
  nectar: 0xe4bb3c,
  nectarDeep: 0x9a6c19,
  lidTop: 0x7a1029,
  lidMottle: 0x6a9238,
  lidUnder: 0xa8344a,
  lidUnderSpot: 0xd9c95a,
  lidEdge: 0x47071a,
  tongue: 0xff7b93,
  tongueDeep: 0xd23e62,
  drool: 0xffe38a,
  leaf: 0x4b9632,
  leafLight: 0x92d35c,
  leafRib: 0xbf3d4b,
  leafRim: 0x2b6620,
  tendril: 0x4f9a30,
  tendrilRed: 0x9a2238,
  brow: 0x3a0513,
  eyeLid: 0x9b1d39,
  lash: 0x2d0410,
  iris: 0xb9d63a,
  bubble: 0xdaf2a2,
  bubbleDeep: 0x93bd52,
  zed: 0xf1f4ff,
  zedEdge: 0x8f9ad6,
  puff: 0xeaf3bd,
  puffDeep: 0xa9c46a,
  sockA: 0xf4efe2,
  sockB: 0xe2464c,
  sockToe: 0x4a6fc4,
  button: 0x3f86e0,
  buttonRim: 0x8cc0ff,
  buttonHole: 0x183a73,
} as const;

/** How the plant's colours turn as it is eaten: a dull, dusty tan multiplies in, with a warm lift. */
const WILT_TINT = new Color(0xc9a58c);
const WILT_GLOW = new Color(0x2c1408);
const WHITE = new Color(0xffffff);
const BLEMISH = new Color(0x3b2414);
const BROWN = new Color(0x8a5a2a);
const _c = new Color();
const _c2 = new Color();

// --- Layout (pitcher space: the urn's own frame, front = +X, up = +Y) ------------------

const FIELD_SCALE = 1.15;
/** The pitcher's front turns this far from the lane (+X) towards the player (+Z), so the face reads. */
const FACE_YAW = 0.85;
/** Where the urn's bottom sits in the soil, and its resting forward lean (radians). */
const PITCHER_POS = new Vector3(-0.02, 0.035, 0);
const LEAN0 = 0.06;
/** The opening (peristome) slants towards the front by this much. */
const TILT = 0.38;
const RIM_C = new Vector3(0.05, 0.85, 0);
const RIM_A = 0.265;
const RIM_B = 0.245;
/** Peristome roll: half-width across the lip and half-thickness. */
const PW = 0.056;
const PT = 0.037;
const RIBS = 30;
/** Section angle where the urn's skin tucks under the lip. */
const SEAM_THETA = -1.2;
const EYE_V = 0.82;
const EYE_DELTA = 0.44;
const EYE_R = 0.13;
const EYE_FACE_ANGLE = 0.32;
const BROW_PHI = 0.5;
const LID_L = 0.6;
const LID_HW = 0.31;
const LID_VAULT = 0.07;
/** Lid angles (radians open from shut): resting (an upright hood behind the mouth), alert, swallowing, burping. */
const ALPHA_IDLE = 1.6;
const ALPHA_ALERT = 2.08;
const ALPHA_GULP = 2.35;
const ALPHA_BURP = 2.75;
const GROW_SECONDS = 1.6;
const REACH_SECONDS = 0.42;
const BURP_SECONDS = 1.4;
const CHEW_SECONDS = 1.9;

const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const X_AXIS = new Vector3(1, 0, 0);

const PITCHER_Q0 = new Quaternion().setFromAxisAngle(Y_AXIS, -FACE_YAW).multiply(new Quaternion().setFromAxisAngle(Z_AXIS, -LEAN0));
/** The urn's resting transform: everything of the pitcher is authored in pitcher space and bound here. */
const PITCHER_REST = new Matrix4().compose(PITCHER_POS, PITCHER_Q0, new Vector3(1, 1, 1));
const PITCHER_REST_INV = PITCHER_REST.clone().invert();
const RIM_Q = new Quaternion().setFromAxisAngle(Z_AXIS, -TILT);
const RIM_M = new Matrix4().compose(RIM_C, RIM_Q, new Vector3(1, 1, 1));
/** The opening's normal (pitcher space). */
const OPENING_N = new Vector3(0, 1, 0).applyQuaternion(RIM_Q);

// --- Rig ---------------------------------------------------------------------------------

/** Body rings (bulges, lumps, sloshing) at these heights along the urn (v: 0 bottom → 1 rim). */
const RING_V = [0, 0.25, 0.5, 0.7, 0.86] as const;
const NODE_V = [...RING_V, 1] as const;
const TENDRIL_BONES = 10;
const LEAVES = [
  { az: 0.3, length: 0.7, width: 0.24, lift: 0.1, unfurl: 2 },
  { az: 1.4, length: 0.8, width: 0.25, lift: 0.06, unfurl: 0 },
  { az: 2.5, length: 0.84, width: 0.25, lift: 0.05, unfurl: 1 },
  { az: -2.45, length: 0.8, width: 0.24, lift: 0.07, unfurl: 3 },
  { az: -1.15, length: 0.76, width: 0.24, lift: 0.08, unfurl: 4 },
] as const;

const B_PITCHER = 0;
const B_RING = 1; // .. B_RING + RING_V.length - 1
const B_RIM = B_RING + RING_V.length;
const B_LID = B_RIM + 1;
const B_FACE = B_LID + 1;
const B_BROW = [B_FACE + 1, B_FACE + 2] as const;
const B_TONGUE = B_FACE + 3;
const B_TONGUE_TIP = B_TONGUE + 1;
const B_DROOL = B_TONGUE_TIP + 1;
const B_DROP = B_DROOL + 1;
const B_TENDRIL = B_DROP + 1;
const B_LEAF = B_TENDRIL + TENDRIL_BONES;
const BONE_COUNT = B_LEAF + LEAVES.length;
/** Bone index for a body node (rings, then the rim). */
const nodeBone = (k: number) => (k < RING_V.length ? B_RING + k : B_RIM);

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// --- A small mesh builder: colours, two-bone skinning and the damage attributes -----------

/** Per-vertex extras: skinning (bone a, bone b with weight wb) and how damage shows here. */
interface VInfo {
  a: number;
  b: number;
  wb: number;
  /** Blemish-proneness, 0 never → 1 first to spot. */
  spot: number;
  /** Signed crease depth when wrinkled (along the normal). */
  wrinkle: number;
  /** Browning weight (leaves: tips first). */
  brown: number;
  gloss: number;
  /** Where a chipped-off part collapses to, and the damage level it breaks at (2 = never). */
  chip: Vector3 | null;
  order: number;
  /** Displacement at full droop. */
  bend: Vector3 | null;
}

const info = (a: number, gloss = 0.5): VInfo => ({ a, b: a, wb: 0, spot: 0, wrinkle: 0, brown: 0, gloss, chip: null, order: 2, bend: null });

type GridFn = (i: number, j: number, p: Vector3, c: Color, v: VInfo) => void;

interface GridOptions {
  matrix?: Matrix4;
  /** Rough outward direction at a point (final space), to orient the winding. */
  outward?: (p: Vector3) => Vector3;
  /** Merge normals of coincident vertices (seams, poles). Default true. */
  weld?: boolean;
}

const _e1 = new Vector3();
const _e2 = new Vector3();
const _fn = new Vector3();

class Geo {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly skinI: number[] = [];
  readonly skinW: number[] = [];
  readonly dmg: number[] = [];
  readonly chip: number[] = [];
  readonly bend: number[] = [];
  readonly index: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  vertex(p: Vector3, n: Vector3, c: Color, v: VInfo): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.skinI.push(v.a, v.b, 0, 0);
    this.skinW.push(1 - v.wb, v.wb, 0, 0);
    this.dmg.push(v.spot, v.wrinkle, v.brown, v.gloss);
    const anchor = v.chip ?? p;
    this.chip.push(anchor.x, anchor.y, anchor.z, v.chip ? v.order : 2);
    const bend = v.bend;
    this.bend.push(bend ? bend.x : 0, bend ? bend.y : 0, bend ? bend.z : 0);
    return this.count - 1;
  }

  /** A (nu+1)×(nv+1) sheet from `at(i, j)`; normals come from its own faces. */
  grid(nu: number, nv: number, at: GridFn, o: GridOptions = {}): void {
    const cols = nv + 1;
    const pts: Vector3[] = [];
    const cs: Color[] = [];
    const vs: VInfo[] = [];
    const nm = o.matrix ? new Matrix3().getNormalMatrix(o.matrix) : null;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const p = new Vector3();
        const c = new Color();
        const v = info(0);
        at(i, j, p, c, v);
        if (o.matrix) {
          p.applyMatrix4(o.matrix);
          v.chip?.applyMatrix4(o.matrix);
          if (v.bend && nm) v.bend.applyMatrix3(nm);
        }
        pts.push(p);
        cs.push(c);
        vs.push(v);
      }
    }
    const tris: number[] = [];
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = i * cols + j;
        tris.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    }
    const normals = pts.map(() => new Vector3());
    for (let t = 0; t < tris.length; t += 3) {
      const pa = pts[tris[t]!]!;
      _e1.subVectors(pts[tris[t + 1]!]!, pa);
      _e2.subVectors(pts[tris[t + 2]!]!, pa);
      _fn.crossVectors(_e1, _e2);
      normals[tris[t]!]!.add(_fn);
      normals[tris[t + 1]!]!.add(_fn);
      normals[tris[t + 2]!]!.add(_fn);
    }
    if (o.weld !== false) {
      const groups = new Map<string, number[]>();
      pts.forEach((p, k) => {
        const key = `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`;
        const list = groups.get(key);
        if (list) list.push(k);
        else groups.set(key, [k]);
      });
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        const sum = new Vector3();
        for (const k of list) sum.add(normals[k]!);
        for (const k of list) normals[k]!.copy(sum);
      }
    }
    normals.forEach((n) => (n.lengthSq() > 1e-20 ? n.normalize() : n.set(0, 1, 0)));
    let flip = false;
    if (o.outward) {
      const mid = Math.floor(nu / 2) * cols + Math.floor(nv / 2);
      flip = normals[mid]!.dot(o.outward(pts[mid]!)) < 0;
    }
    const start = this.count;
    pts.forEach((p, k) => this.vertex(p, flip ? normals[k]!.negate() : normals[k]!, cs[k]!, vs[k]!));
    for (let t = 0; t < tris.length; t += 3) {
      if (flip) this.index.push(start + tris[t]!, start + tris[t + 2]!, start + tris[t + 1]!);
      else this.index.push(start + tris[t]!, start + tris[t + 1]!, start + tris[t + 2]!);
    }
  }

  /** Adds a three.js geometry (moved by `matrix`), with a solid or per-vertex colour and its extras. */
  mesh(g: BufferGeometry, matrix: Matrix4 | null, color: number | ((p: Vector3, out: Color) => void), extras: (p: Vector3) => VInfo): void {
    const pos = g.attributes.position!;
    if (!g.attributes.normal) g.computeVertexNormals();
    const nor = g.attributes.normal!;
    const col = g.attributes.color;
    const nm = matrix ? new Matrix3().getNormalMatrix(matrix) : null;
    const start = this.count;
    const p = new Vector3();
    const n = new Vector3();
    const c = new Color();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i);
      if (matrix && nm) {
        p.applyMatrix4(matrix);
        n.applyMatrix3(nm).normalize();
      }
      if (typeof color === "number") {
        c.set(color);
        if (col) c.multiply(_c.setRGB(col.getX(i), col.getY(i), col.getZ(i)));
      } else color(p, c);
      this.vertex(p, n, c, extras(p));
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.index.push(start + g.index.getX(i));
    else for (let i = 0; i < pos.count; i++) this.index.push(start + i);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(this.skinI), 4));
    g.setAttribute("skinWeight", new BufferAttribute(new Float32Array(this.skinW), 4));
    g.setAttribute("aDamage", new BufferAttribute(new Float32Array(this.dmg), 4));
    g.setAttribute("aChip", new BufferAttribute(new Float32Array(this.chip), 4));
    g.setAttribute("aBend", new BufferAttribute(new Float32Array(this.bend), 3));
    g.setIndex(new BufferAttribute(this.count > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Gives a geometry drawn with the plant material harmless damage attributes (eyelids). */
function withQuietDamage(g: BufferGeometry): BufferGeometry {
  const n = g.attributes.position!.count;
  const dmg = new Float32Array(n * 4);
  const chip = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    dmg[i * 4 + 3] = 0.6;
    chip[i * 4 + 3] = 2;
  }
  g.setAttribute("aDamage", new BufferAttribute(dmg, 4));
  g.setAttribute("aChip", new BufferAttribute(chip, 4));
  g.setAttribute("aBend", new BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

/** Skinning between two neighbouring nodes of a chain at parameter s. */
function chainSkin(s: number, nodes: readonly number[], bone: (k: number) => number, v: VInfo): void {
  let k = 0;
  while (k < nodes.length - 2 && s > nodes[k + 1]!) k++;
  const w = smoothstep(0, 1, (s - nodes[k]!) / (nodes[k + 1]! - nodes[k]!));
  v.a = bone(k);
  v.b = bone(k + 1);
  v.wb = w;
}

// --- The urn -----------------------------------------------------------------------------

/** Urn profile (radius, height) from the bottom pole up to just under the lip. */
const PROFILE = new CatmullRomCurve3(
  (
    [
      [0, 0],
      [0.17, 0.012],
      [0.31, 0.05],
      [0.4, 0.12],
      [0.448, 0.21],
      [0.455, 0.3],
      [0.433, 0.4],
      [0.385, 0.49],
      [0.325, 0.58],
      [0.29, 0.655],
      [0.285, 0.72],
      [0.3, 0.78],
    ] as const
  ).map(([r, y]) => new Vector3(r, y, 0)),
  false,
  "centripetal",
);
const PROFILE_TABLE = Array.from({ length: 257 }, (_, i) => PROFILE.getPointAt(i / 256));
function profileAt(v: number, out: Vector3): Vector3 {
  const x = clamp01(v) * 256;
  const i = Math.min(255, Math.floor(x));
  return out.copy(PROFILE_TABLE[i]!).lerp(PROFILE_TABLE[i + 1]!, x - i);
}

/** A point on the peristome (rim frame: opening centre at the origin, its normal +Y, front +X). θ = 0 outer edge, π/2 top, π inner edge. */
function rimPoint(phi: number, theta: number, out: Vector3, ribs = true): Vector3 {
  const back = Math.exp(-((wrapAngle(phi - Math.PI) / 0.62) ** 2));
  const front = Math.exp(-((wrapAngle(phi) / 0.7) ** 2));
  const cx = RIM_A * Math.cos(phi);
  const cz = RIM_B * Math.sin(phi);
  let rx = Math.cos(phi) / RIM_A;
  let rz = Math.sin(phi) / RIM_B;
  const rl = Math.hypot(rx, rz);
  rx /= rl;
  rz /= rl;
  // A thick lip that swells into a "neck" at the back, where the lid is hinged, and pouts at the front.
  const w = PW * (1 + 0.3 * back + 0.12 * front);
  const h = PT * (1 + 0.45 * back + 0.1 * front);
  const roll = -0.42;
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  const ur = ct * w;
  const uy = st * h;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  let r = ur * cr - uy * sr;
  let y = ur * sr + uy * cr;
  if (ribs) {
    // Glossy ridges run across the lip, standing proud on top.
    const rib = Math.pow(0.5 + 0.5 * Math.cos(RIBS * phi), 2.2) - 0.35;
    const bump = 0.009 * rib * smoothstep(-0.55, 0.35, st);
    r += Math.cos(theta + roll) * bump;
    y += Math.sin(theta + roll) * bump;
  }
  return out.set(cx + rx * r, y + 0.03 * back, cz + rz * r);
}

const _seam = new Vector3();
const _base1 = new Vector3();
const _prof = new Vector3();
/** Where the urn's skin meets the lip (pitcher space). */
function seamPoint(phi: number, out: Vector3): Vector3 {
  return rimPoint(phi, SEAM_THETA, out, false).applyMatrix4(RIM_M);
}

/** A point on the urn: φ around (0 = front), v from the bottom pole (0) to the lip (1). Pitcher space. */
function bodyPoint(phi: number, v: number, out: Vector3): Vector3 {
  profileAt(v, _prof);
  const front = Math.max(0, Math.cos(phi));
  // A little pot belly pushes forward.
  const belly = 0.045 * Math.exp(-(((v - 0.38) / 0.2) ** 2)) * front * front;
  const r = _prof.x;
  out.set(r * Math.cos(phi) + belly, _prof.y, r * 0.97 * Math.sin(phi));
  // Fade in the correction that makes the top meet the slanted lip.
  const s = smoothstep(0.45, 1, v);
  profileAt(1, _base1);
  seamPoint(phi, _seam);
  out.x += (_seam.x - _base1.x * Math.cos(phi)) * s;
  out.y += (_seam.y - _base1.y) * s;
  out.z += (_seam.z - _base1.x * 0.97 * Math.sin(phi)) * s;
  return out;
}

const _bp = new Vector3();
const _bq = new Vector3();
/** Outward surface normal of the urn (pitcher space), by finite differences. */
function bodyNormal(phi: number, v: number, out: Vector3): Vector3 {
  const e = 1e-3;
  bodyPoint(phi + e, v, _bp).sub(bodyPoint(phi - e, v, _bq));
  const dPhi = _e1.copy(_bp);
  bodyPoint(phi, Math.min(1, v + e), _bp).sub(bodyPoint(phi, Math.max(0, v - e), _bq));
  return out.crossVectors(dPhi, _bp).normalize().negate();
}

/** Rest centre of the urn's cross-section at v (pitcher space): where each body ring bone sits. */
function ringCentre(v: number): Vector3 {
  const sum = new Vector3();
  const p = new Vector3();
  for (let k = 0; k < 16; k++) sum.add(bodyPoint((k / 16) * Math.PI * 2, v, p));
  return sum.multiplyScalar(1 / 16);
}
const RING_REST = RING_V.map((v) => ringCentre(v));

function bodyColor(phi: number, v: number, p: Vector3, out: Color): Color {
  const dphi = wrapAngle(phi);
  out.set(C.bodyDeep).lerp(_c.set(C.body), smoothstep(0, 0.38, v));
  out.lerp(_c.set(C.bodyTop), smoothstep(0.6, 0.97, v) * 0.55);
  // A softer, rosier tummy in front.
  out.lerp(_c.set(C.tummy), Math.exp(-((dphi / 0.95) ** 2) - ((v - 0.42) / 0.2) ** 2) * 0.42);
  // Green mottling, kept off the face.
  const face = Math.exp(-((dphi / 0.8) ** 2) - ((v - EYE_V) / 0.16) ** 2);
  const n = fbm3(p.x * 4.3 + 1.3, p.y * 4.3, p.z * 4.3, 11);
  const n2 = valueNoise3(p.x * 11 + 3, p.y * 11, p.z * 11, 12);
  const mottle = smoothstep(0.55, 0.66, n * 0.6 + n2 * 0.4) * (1 - 0.95 * face) * (0.25 + 0.75 * (1 - smoothstep(0.1, 0.75, v)));
  out.lerp(_c.set(C.mottle).lerp(_c2.set(C.mottleDeep), smoothstep(0.6, 0.72, n)), mottle * 0.8);
  // Fine veins running up the urn.
  const vein = Math.pow(Math.abs(Math.sin(phi * 11 + 3 * n)), 16) * smoothstep(0.08, 0.3, v) * (1 - smoothstep(0.85, 1, v));
  out.lerp(_c.set(C.vein), vein * 0.45 * (1 - face));
  // Dark freckles.
  const fr = valueNoise3(p.x * 24, p.y * 24, p.z * 24, 5);
  out.lerp(_c.set(C.freckle), smoothstep(0.76, 0.84, fr) * (1 - face) * 0.75);
  // Blushing cheeks under the eyes.
  for (const side of [-1, 1]) {
    const blush = Math.exp(-(((dphi - side * 0.8) / 0.2) ** 2) - ((v - (EYE_V - 0.075)) / 0.055) ** 2);
    out.lerp(_c.set(C.cheek), blush * 0.75);
  }
  // Shade tucked under the lip.
  out.multiplyScalar(1 - 0.3 * smoothstep(0.93, 1, v));
  return out;
}

function buildBody(geo: Geo): void {
  const NV = 40;
  const NPHI = 64;
  geo.grid(
    NV,
    NPHI,
    (i, j, p, c, v) => {
      const s = i / NV;
      const vv = s;
      const phi = (j / NPHI) * Math.PI * 2;
      bodyPoint(phi, vv, p);
      bodyColor(phi, vv, p, c);
      chainSkin(vv, NODE_V, nodeBone, v);
      v.gloss = 0.85;
      v.spot = clamp01((fbm3(p.x * 6.5, p.y * 6.5, p.z * 6.5, 9) - 0.5) * 3.4) * (1 - smoothstep(0.92, 1, vv));
      v.wrinkle = 0.022 * Math.sin(phi * 15 + 4 * fbm3(p.x * 3, p.y * 3, p.z * 3, 2)) * smoothstep(0.05, 0.3, vv) * (1 - smoothstep(0.82, 0.97, vv));
    },
    { matrix: PITCHER_REST, outward: (p) => p.clone().sub(new Vector3(0, 0.4, 0)) },
  );
}

// --- Peristome, teeth, throat ---------------------------------------------------------

interface Chip {
  phi: number;
  half: number;
  order: number;
}

/** Where the rim chips, in order of breaking. */
const CHIPS: readonly Chip[] = (() => {
  const rng = new Random(77);
  const list: Chip[] = [];
  const n = 9;
  for (let k = 0; k < n; k++) {
    list.push({ phi: ((k + rng.range(0.15, 0.85)) / n) * Math.PI * 2, half: rng.range(0.1, 0.17), order: 0 });
  }
  // A shuffled breaking order, spread over the damage range.
  const orders = list.map((_, k) => 0.12 + (0.82 * k) / (n - 1));
  for (let k = orders.length - 1; k > 0; k--) {
    const r = rng.int(0, k);
    [orders[k], orders[r]] = [orders[r]!, orders[k]!];
  }
  list.forEach((chip, k) => (chip.order = orders[k]!));
  return list;
})();

function chipAt(phi: number): { chip: Chip; depth: number } | null {
  for (const chip of CHIPS) {
    const d = Math.abs(wrapAngle(phi - chip.phi));
    if (d < chip.half) return { chip, depth: 1 - d / chip.half };
  }
  return null;
}

function buildPeristome(geo: Geo): void {
  const NPHI = 128;
  const NT = 12;
  const m = new Matrix4().multiplyMatrices(PITCHER_REST, RIM_M);
  geo.grid(
    NPHI,
    NT,
    (i, j, p, c, v) => {
      const phi = (i / NPHI) * Math.PI * 2;
      const theta = (j / NT) * Math.PI * 2;
      rimPoint(phi, theta, p);
      const rib = Math.pow(0.5 + 0.5 * Math.cos(RIBS * phi), 2.2);
      const top = Math.sin(theta);
      const back = Math.exp(-((wrapAngle(phi - Math.PI) / 0.62) ** 2));
      c.set(C.rim).lerp(_c.set(C.rimLight), rib * smoothstep(-0.2, 0.7, top) * 0.75);
      c.lerp(_c.set(C.rimDark), (1 - rib) * 0.55 * smoothstep(-0.3, 0.6, top));
      // Inked outer edge, and a darker wine neck behind.
      c.lerp(_c.set(C.rimDark), smoothstep(0.7, 1, Math.cos(theta)) * smoothstep(-0.6, 0.2, -top) * 0.5);
      c.lerp(_c.set(C.rimBack), back * 0.45);
      v.a = B_RIM;
      v.gloss = 1;
      v.spot = clamp01((valueNoise3(p.x * 20, p.y * 20, p.z * 20, 4) - 0.5) * 2.2) * 0.8;
      const hit = chipAt(phi);
      if (hit && top > -0.45) {
        // A chip: the top of the lip breaks away into a notch, widest in the middle.
        const anchor = rimPoint(phi, Math.PI * 1.5, new Vector3(), false).lerp(rimPoint(phi, 0, new Vector3(), false), 0.35);
        anchor.y -= 0.01;
        v.chip = anchor;
        v.order = hit.chip.order + 0.06 * (1 - hit.depth);
      }
    },
    { matrix: m, outward: (p) => p.clone().sub(new Vector3(0, 0.9, 0)).setY(0.3) },
  );
}

function buildTeeth(geo: Geo): void {
  const m = new Matrix4().multiplyMatrices(PITCHER_REST, RIM_M);
  const N = 28;
  const cone = new ConeGeometry(1, 1, 6, 1);
  cone.translate(0, 0.5, 0);
  const base = new Vector3();
  const inner = new Vector3();
  for (let k = 0; k < N; k++) {
    const phi = ((k + 0.5) / N) * Math.PI * 2;
    // Line each tooth up with a ridge.
    const ridge = (Math.round((phi * RIBS) / (Math.PI * 2)) * Math.PI * 2) / RIBS;
    const back = Math.exp(-((wrapAngle(ridge - Math.PI) / 0.55) ** 2));
    if (back > 0.5) continue; // the lid's hinge sits there
    const front = Math.exp(-((wrapAngle(ridge) / 1.1) ** 2));
    rimPoint(ridge, Math.PI + 0.25, base, false);
    rimPoint(ridge, Math.PI, inner, false);
    const inward = new Vector3(-Math.cos(ridge) / RIM_A, 0, -Math.sin(ridge) / RIM_B).normalize();
    const dir = inward.multiplyScalar(0.55).add(new Vector3(0, -0.85, 0)).normalize();
    const length = 0.042 + 0.03 * front;
    const radius = 0.0125 + 0.004 * front;
    const q = new Quaternion().setFromUnitVectors(Y_AXIS, dir);
    const tm = new Matrix4().compose(base.clone().lerp(inner, 0.3), q, new Vector3(radius, length, radius));
    const world = new Matrix4().multiplyMatrices(m, tm);
    const root = base.clone().applyMatrix4(m);
    const hit = chipAt(ridge);
    geo.mesh(
      cone,
      world,
      (p, out) => out.set(C.toothBase).lerp(_c.set(C.tooth), smoothstep(0.0, 0.6, p.distanceTo(root) / length)),
      () => {
        const v = info(B_RIM, 1);
        if (hit) {
          v.chip = root.clone();
          v.order = hit.chip.order;
        }
        return v;
      },
    );
  }
  cone.dispose();
}

const THROAT_ROWS = 8;
function buildThroat(geo: Geo): void {
  const m = new Matrix4().multiplyMatrices(PITCHER_REST, RIM_M);
  const NPHI = 48;
  const depth = 0.26;
  const edge = new Vector3();
  const axis = new Vector3(0, 0, 0).applyMatrix4(m);
  const axisN = new Vector3(0, 1, 0).applyQuaternion(RIM_Q).applyQuaternion(PITCHER_Q0);
  geo.grid(
    THROAT_ROWS,
    NPHI,
    (i, j, p, c, v) => {
      const s = i / THROAT_ROWS;
      const phi = (j / NPHI) * Math.PI * 2;
      rimPoint(phi, Math.PI + 0.55, edge, false);
      const shrink = 1 - 0.3 * s * s;
      p.set(edge.x * shrink, edge.y - depth * Math.pow(s, 1.1), edge.z * shrink);
      c.set(C.throatTop).lerp(_c.set(C.throat), smoothstep(0, 0.35, s)).lerp(_c.set(C.throatDeep), smoothstep(0.35, 1, s));
      v.a = B_RIM;
      v.gloss = 0.5;
    },
    {
      matrix: m,
      // Faces the inside: towards the axis.
      outward: (p) => {
        const d = p.clone().sub(axis);
        return d.addScaledVector(axisN, -d.dot(axisN)).negate();
      },
    },
  );
  // A pool of golden nectar soup at the bottom of the throat.
  geo.grid(
    4,
    NPHI,
    (i, j, p, c, v) => {
      const s = 1 - i / 4;
      const phi = (j / NPHI) * Math.PI * 2;
      rimPoint(phi, Math.PI + 0.55, edge, false);
      const shrink = 0.72 * s;
      p.set(edge.x * shrink, edge.y - depth * 0.93, edge.z * shrink);
      c.set(C.nectarDeep).lerp(_c.set(C.nectar), smoothstep(1, 0.2, s));
      v.a = B_RIM;
      v.gloss = 1.2;
    },
    { matrix: m, outward: () => axisN },
  );
}

// --- Lid ----------------------------------------------------------------------------------

/** Where the lid is hinged (pitcher space). */
const LID_HINGE = rimPoint(Math.PI, Math.PI * 0.5, new Vector3(), false).applyMatrix4(RIM_M).add(new Vector3(0.012, 0.0, 0));
const LID_Q0 = RIM_Q.clone();
/** The hinge in the rim's own frame (it rides the rim as the mouth stretches). */
const LID_HINGE_RIM = LID_HINGE.clone().applyMatrix4(RIM_M.clone().invert());

function lidHalfWidth(u: number): number {
  // A broad oval, cut off at the hinge, so it sits on the lip's neck like a hood.
  const blade = LID_HW * Math.sqrt(Math.max(0, 1 - ((u - 0.43) / 0.57) ** 2));
  const neck = 0.12 * (1 - smoothstep(0.0, 0.2, u));
  // Smooth union of the neck and the blade.
  const k = 0.03;
  const h = clamp01(0.5 + (0.5 * (blade - neck)) / k);
  return blade * h + neck * (1 - h) + k * h * (1 - h);
}

interface Tear {
  u: number;
  side: number;
  width: number;
  depth: number;
  order: number;
}
/** Tears in the lid's edge, in order of ripping. */
const TEARS: readonly Tear[] = [
  { u: 0.8, side: 1, width: 0.07, depth: 0.13, order: 0.3 },
  { u: 0.58, side: -1, width: 0.065, depth: 0.12, order: 0.52 },
  { u: 0.99, side: 0, width: 0.09, depth: 0.16, order: 0.7 },
  { u: 0.4, side: 1, width: 0.06, depth: 0.1, order: 0.86 },
];

/** A point on the lid (lid space: hinge at the origin, +X towards its tip when shut, +Y up). */
function lidPoint(u: number, theta: number, out: Vector3): Vector3 {
  const hw = lidHalfWidth(u);
  const z = hw * Math.cos(theta);
  const zn = z / LID_HW;
  const vault = LID_VAULT * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.04)), 0.7) * (1 - 0.95 * zn * zn);
  const th = (0.011 + 0.012 * (1 - u)) * Math.min(1, hw / 0.05);
  // The tip curls down a little over the mouth, and the hinge end sinks into the lip's neck.
  const curl = -0.05 * smoothstep(0.7, 1, u) ** 2;
  return out.set(u * LID_L, vault + th * Math.sin(theta) + 0.012 + curl - 0.02 * (1 - smoothstep(0, 0.12, u)), z);
}

function buildLid(geo: Geo): void {
  const NU = 30;
  const NT = 24;
  const bind = new Matrix4().multiplyMatrices(PITCHER_REST, new Matrix4().compose(LID_HINGE, LID_Q0, new Vector3(1, 1, 1)));
  const local = new Vector3();
  geo.grid(
    NU,
    NT,
    (i, j, p, c, v) => {
      const u = i / NU;
      const theta = (j / NT) * Math.PI * 2;
      lidPoint(u, theta, p);
      local.copy(p);
      const top = Math.sin(theta);
      const hw = lidHalfWidth(u);
      const across = hw > 1e-4 ? Math.cos(theta) : 0;
      const n = fbm3(p.x * 4 + 4, p.z * 4, p.y * 4, 21);
      if (top >= 0) {
        // Top: wine red, mottled green, veined from the hinge.
        c.set(C.lidTop).lerp(_c.set(C.bodyTop), smoothstep(0.2, 0.9, u) * 0.4);
        c.lerp(_c.set(C.lidMottle), smoothstep(0.6, 0.72, n) * 0.55);
        const vein = Math.pow(Math.abs(Math.sin(Math.atan2(p.z, p.x + 0.05) * 9)), 14) * smoothstep(0.1, 0.4, u);
        c.lerp(_c.set(C.vein), vein * 0.5);
        c.lerp(_c.set(C.freckle), smoothstep(0.8, 0.86, valueNoise3(p.x * 26, p.z * 26, 1, 8)) * 0.7);
      } else {
        // Underside: a pale yellow-green, freckled with red nectar glands.
        c.set(C.lidUnder).lerp(_c.set(C.lidTop), 1 - smoothstep(0.05, 0.3, u));
        c.lerp(_c.set(C.lidUnderSpot), smoothstep(0.8, 0.86, valueNoise3(p.x * 15, p.z * 15, 3, 6)) * 0.8 * smoothstep(0.15, 0.3, u));
      }
      // An inked rim.
      c.lerp(_c.set(C.lidEdge), smoothstep(0.82, 1, Math.abs(across)) * smoothstep(0.08, 0.2, u) * 0.75);
      c.lerp(_c.set(C.lidEdge), smoothstep(0.95, 1, u) * 0.6);
      v.a = B_LID;
      v.gloss = top >= 0 ? 0.6 : 0.5;
      v.spot = clamp01((fbm3(p.x * 7, p.z * 7, 2, 13) - 0.48) * 3);
      v.wrinkle = 0.012 * Math.sin(Math.atan2(p.z, p.x + 0.05) * 13 + 3 * n) * smoothstep(0.15, 0.5, u) * top;
      // Drooping: the tip and the edges sag.
      v.bend = new Vector3(0, -0.11 * u * u - 0.05 * u * across * across, 0.025 * u * u);
      // Tears: V-shaped rips into the edge.
      const edgeDist = hw * (1 - Math.abs(across));
      for (const tear of TEARS) {
        if (tear.side !== 0 && Math.sign(across) !== tear.side) continue;
        const dist = tear.side === 0 ? (1 - u) * LID_L + Math.abs(p.z) * 0.6 : edgeDist;
        const along = tear.side === 0 ? Math.abs(p.z) : Math.abs(u - tear.u) * LID_L;
        if (dist > tear.depth || along > tear.width * (1 - dist / tear.depth) + 1e-4) continue;
        const apex = tear.side === 0 ? lidPoint(1 - tear.depth / LID_L, Math.PI * 0.5, new Vector3()).setZ(0) : lidPoint(tear.u, tear.side > 0 ? 0 : Math.PI, new Vector3());
        if (tear.side !== 0) apex.z -= tear.side * tear.depth;
        apex.y = p.y;
        v.chip = apex;
        v.order = tear.order + 0.05 * (along / tear.width);
        break;
      }
    },
    { matrix: bind, outward: (p) => p.clone().sub(new Vector3(0, -1, 0)) },
  );
}

// --- Face ----------------------------------------------------------------------------------

const _en = new Vector3();
function eyeCenters(): Vector3[] {
  const centers = [-1, 1].map((side) => {
    const p = bodyPoint(side * EYE_DELTA, EYE_V, new Vector3());
    bodyNormal(side * EYE_DELTA, EYE_V, _en);
    return p.addScaledVector(_en, -EYE_R * 0.42);
  });
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  const zz = (Math.abs(centers[0]!.z) + Math.abs(centers[1]!.z)) / 2;
  centers[0]!.set(x, y, -zz);
  centers[1]!.set(x, y, zz);
  return centers;
}
const EYES = eyeCenters();
/** The face bone sits between the eyes (pitcher space). */
const FACE_AT = new Vector3(EYES[0]!.x, EYES[0]!.y, 0);
/** Where the face bone's anchor sits on the urn (for following the body rings). */
const FACE_SKIN = (() => {
  const v = info(0);
  chainSkin(EYE_V, NODE_V, (k) => k, v);
  return v;
})();

interface BrowRest {
  pos: Vector3;
  normal: Vector3;
  up: Vector3;
}
/** Brows sit on the front of the lip, right above the eyes (rim frame): the peristome is its brow ridge. */
function browRests(): BrowRest[] {
  return [-1, 1].map((side) => {
    const phi = side * BROW_PHI;
    const theta = -0.2;
    const pos = rimPoint(phi, theta, new Vector3(), false);
    const rhat = new Vector3(Math.cos(phi) / RIM_A, 0, Math.sin(phi) / RIM_B).normalize();
    const roll = -0.42;
    const normal = rhat.clone().multiplyScalar(Math.cos(theta + roll)).add(new Vector3(0, Math.sin(theta + roll), 0)).normalize();
    const up = new Vector3(0, 1, 0).addScaledVector(normal, -normal.y).normalize();
    pos.addScaledVector(normal, 0.006);
    return { pos, normal, up };
  });
}
const BROWS = browRests();

function buildBrows(geo: Geo): void {
  BROWS.forEach((rest, k) => {
    const along = new Vector3().crossVectors(rest.up, rest.normal).normalize();
    const brow = new SphereGeometry(1, 14, 8);
    brow.scale(0.07, 0.021, 0.018);
    const pos = brow.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / 0.07;
      // Arched, tapering towards the outer end.
      const outer = Math.max(0, u * (k === 0 ? 1 : -1));
      pos.setY(i, pos.getY(i) * (1 - 0.45 * outer) - 0.012 * u * u);
    }
    brow.computeVertexNormals();
    const m = new Matrix4().makeBasis(along, rest.up, rest.normal).setPosition(rest.pos);
    geo.mesh(brow, new Matrix4().multiplyMatrices(PITCHER_REST, RIM_M).multiply(m), C.brow, () => info(B_BROW[k]!, 0.7));
    brow.dispose();
  });
}

/** The nectar tongue's root (pitcher space): inside the front of the mouth, lying in the opening. */
const TONGUE_AT = rimPoint(0, Math.PI, new Vector3(), false).multiplyScalar(0.78).setY(-0.035).applyMatrix4(RIM_M);
const TONGUE_TIP = 0.07;

function buildTongue(geo: Geo): void {
  const bind = new Matrix4().multiplyMatrices(PITCHER_REST, new Matrix4().compose(TONGUE_AT, RIM_Q, new Vector3(1, 1, 1)));
  const NU = 14;
  const NT = 12;
  geo.grid(
    NU,
    NT,
    (i, j, p, c, v) => {
      const u = i / NU;
      const theta = (j / NT) * Math.PI * 2;
      const hw = 0.068 * Math.pow(Math.sin(Math.PI * (0.22 + 0.78 * u)), 0.55) * (1 - 0.1 * u);
      const zz = hw * Math.cos(theta);
      const groove = 0.007 * Math.exp(-((zz / 0.016) ** 2)) * Math.max(0, Math.sin(theta));
      const th = 0.016 * Math.pow(Math.sin(Math.PI * (0.22 + 0.78 * u)), 0.4);
      p.set(-0.05 + u * 0.2, th * Math.sin(theta) - groove, zz);
      c.set(C.tongue).lerp(_c.set(C.tongueDeep), Math.exp(-((zz / 0.012) ** 2)) * 0.6 + (Math.sin(theta) < 0 ? 0.35 : 0));
      v.a = B_TONGUE;
      v.b = B_TONGUE_TIP;
      v.wb = smoothstep(0.0, TONGUE_TIP + 0.04, p.x);
      v.gloss = 1.1;
    },
    { matrix: bind, outward: (p) => p.clone().sub(new Vector3(0, -2, 0)) },
  );
}

/** Where drool hangs from the front lip (pitcher space). */
const DROOL_AT = rimPoint(0.18, -0.5, new Vector3(), false).applyMatrix4(RIM_M);
const DROOL_LEN = 0.1;
const PITCHER_Q0_INV = PITCHER_Q0.clone().invert();

function buildDrool(geo: Geo): void {
  const anchor = DROOL_AT.clone().applyMatrix4(PITCHER_REST);
  const strand = new CylinderGeometry(0.011, 0.007, DROOL_LEN, 6, 3, true);
  strand.translate(anchor.x, anchor.y - DROOL_LEN / 2, anchor.z);
  geo.mesh(strand, null, C.drool, () => info(B_DROOL, 1.2));
  const drop = new SphereGeometry(0.036, 10, 8);
  const pos = drop.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // A teardrop: pointed on top.
    const k = y > 0 ? 1 - 0.65 * (y / 0.036) : 1;
    pos.setXYZ(i, pos.getX(i) * k, y * 1.25, pos.getZ(i) * k);
  }
  drop.computeVertexNormals();
  drop.translate(anchor.x, anchor.y - DROOL_LEN, anchor.z);
  geo.mesh(drop, null, C.drool, () => info(B_DROP, 1.3));
  strand.dispose();
  drop.dispose();
}

// --- Tendril and rosette --------------------------------------------------------------

/** The tendril's attachment on the urn's back (pitcher space → model). */
const TENDRIL_ATTACH = (() => {
  const phi = 2.05;
  const v = 0.42;
  const p = bodyPoint(phi, v, new Vector3());
  const n = bodyNormal(phi, v, new Vector3());
  return p.addScaledVector(n, -0.008).applyMatrix4(PITCHER_REST);
})();

/** The rest curve: from the rosette's heart, out along the ground, a curly loop, then up into the urn's back. */
const TENDRIL_POINTS = (() => {
  const pts: Vector3[] = [new Vector3(-0.1, 0.03, 0.13), new Vector3(-0.27, 0.06, 0.33), new Vector3(-0.42, 0.1, 0.45)];
  // A pig-tail curl facing the player.
  const centre = new Vector3(-0.53, 0.2, 0.47);
  const radius = 0.085;
  for (let k = 1; k <= 9; k++) {
    const a = -Math.PI / 2 - 0.45 + (k / 9) * Math.PI * 2;
    pts.push(new Vector3(centre.x - Math.cos(a) * radius, centre.y + Math.sin(a) * radius, centre.z - 0.03 * (k / 9)));
  }
  pts.push(new Vector3(-0.5, 0.33, 0.34), TENDRIL_ATTACH.clone().lerp(new Vector3(-0.5, 0.33, 0.34), 0.45), TENDRIL_ATTACH.clone());
  return pts;
})();
const TENDRIL_CURVE = new CatmullRomCurve3(TENDRIL_POINTS, false, "centripetal");
const TENDRIL_S = Array.from({ length: TENDRIL_BONES }, (_, k) => k / (TENDRIL_BONES - 1));
const TENDRIL_REST = TENDRIL_S.map((s) => TENDRIL_CURVE.getPointAt(s));
/** How much each tendril bone follows the urn (0 at the rosette, 1 at the urn). */
const TENDRIL_FOLLOW = TENDRIL_S.map((s) => smoothstep(0.05, 1, s) ** 1.4);

function buildTendril(geo: Geo): void {
  const SEG = 84;
  const RAD = 7;
  const frames = TENDRIL_CURVE.computeFrenetFrames(SEG, false);
  geo.grid(
    SEG,
    RAD,
    (i, j, p, c, v) => {
      const s = i / SEG;
      const a = (j / RAD) * Math.PI * 2;
      const r = (0.018 + 0.008 * s + 0.014 * smoothstep(0.9, 1, s)) * (s < 0.03 ? 0.6 + (0.4 * s) / 0.03 : 1);
      const at = TENDRIL_CURVE.getPointAt(s);
      const n = frames.normals[i]!;
      const b = frames.binormals[i]!;
      p.copy(at).addScaledVector(n, Math.cos(a) * r).addScaledVector(b, Math.sin(a) * r);
      c.set(C.tendril).lerp(_c.set(C.tendrilRed), smoothstep(0.55, 1, s) * 0.75);
      c.offsetHSL(0, 0, 0.06 * Math.sin(a * 2) * 0.5);
      chainSkin(s, TENDRIL_S, (k) => B_TENDRIL + k, v);
      v.gloss = 0.6;
      v.brown = 0.4 + 0.4 * (1 - s);
    },
    { outward: () => new Vector3(0, 1, 0), weld: true },
  );
}

const LEAF_BASE_R = 0.1;
function leafBind(def: (typeof LEAVES)[number]): Matrix4 {
  const base = new Vector3(Math.cos(def.az) * LEAF_BASE_R, 0.07, Math.sin(def.az) * LEAF_BASE_R);
  const q = new Quaternion().setFromAxisAngle(Y_AXIS, -def.az).multiply(new Quaternion().setFromAxisAngle(Z_AXIS, def.lift));
  return new Matrix4().compose(base, q, new Vector3(1, 1, 1));
}
const LEAF_REST = LEAVES.map((def) => {
  const pos = new Vector3();
  const quat = new Quaternion();
  leafBind(def).decompose(pos, quat, new Vector3());
  return { pos, quat };
});

function buildLeaf(geo: Geo, def: (typeof LEAVES)[number], index: number): void {
  const NU = 16;
  const NT = 10;
  const L = def.length;
  const W = def.width;
  geo.grid(
    NU,
    NT,
    (i, j, p, c, v) => {
      const u = i / NU;
      const theta = (j / NT) * Math.PI * 2;
      const hw = (W / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.07 + u * 0.93)), 0.7) * (1 - 0.3 * u * u);
      const zz = hw * Math.cos(theta);
      const fold = 0.32 * Math.abs(zz);
      const arch = L * (0.12 * Math.sin(Math.PI * u) - 0.16 * u * u);
      const th = 0.008 * (1 - 0.6 * u);
      p.set(u * L, arch + fold + th * Math.sin(theta), zz);
      const across = hw > 1e-5 ? Math.abs(Math.cos(theta)) : 0;
      c.set(C.leaf).lerp(_c.set(C.leafLight), (1 - across) * 0.35 * (1 - u * 0.4));
      c.lerp(_c.set(C.leafRib), (1 - smoothstep(0.04, 0.16, across)) * 0.55 * smoothstep(0.05, 0.3, u));
      c.lerp(_c.set(C.leafRim), smoothstep(0.82, 1, across) * 0.6);
      if (Math.sin(theta) < 0) c.multiplyScalar(0.8);
      c.offsetHSL(0, 0, (valueNoise3(p.x * 14, p.z * 14, index, 3) - 0.5) * 0.06);
      v.a = B_LEAF + index;
      v.gloss = 0.75;
      v.brown = 0.15 + 0.85 * u;
      v.spot = clamp01((valueNoise3(p.x * 12, p.z * 12, index, 5) - 0.45) * 2) * 0.7;
      // Drying leaves curl their tips up.
      v.bend = new Vector3(0, 0.07 * u * u, 0);
    },
    { matrix: leafBind(def), outward: () => new Vector3(0, 1, 0) },
  );
}

// --- Bubbles, "Z"s, the burp puff and the leftovers ---------------------------------------

const BUBBLES = 9;
const ZEDS = 2;

function buildBubbles(): BufferGeometry {
  const rng = new Random(5150);
  const parts: BufferGeometry[] = [];
  const sphere = new SphereGeometry(1, 10, 8);
  const add = (g: BufferGeometry, b1: number[], b2: number[], start: number[], color: (p: Vector3, out: Color) => void) => {
    const n = g.attributes.position!.count;
    const out = g.clone();
    out.deleteAttribute("uv");
    const col = new Float32Array(n * 3);
    const a1 = new Float32Array(n * 4);
    const a2 = new Float32Array(n * 4);
    const st = new Float32Array(n * 3);
    const p = new Vector3();
    const c = new Color();
    const pos = out.attributes.position!;
    for (let i = 0; i < n; i++) {
      color(p.fromBufferAttribute(pos, i), c);
      // Authored at its start, full size (the shader moves and scales it about aStart).
      pos.setXYZ(i, start[0]! + p.x * b1[2]!, start[1]! + p.y * b1[2]!, start[2]! + p.z * b1[2]!);
      col.set([c.r, c.g, c.b], i * 3);
      a1.set(b1, i * 4);
      a2.set(b2, i * 4);
      st.set(start, i * 3);
    }
    out.setAttribute("color", new BufferAttribute(col, 3));
    out.setAttribute("aB1", new BufferAttribute(a1, 4));
    out.setAttribute("aB2", new BufferAttribute(a2, 4));
    out.setAttribute("aStart", new BufferAttribute(st, 3));
    if (!out.index) {
      const idx: number[] = [];
      for (let i = 0; i < n; i++) idx.push(i);
      out.setIndex(idx);
    }
    parts.push(out);
  };
  for (let k = 0; k < BUBBLES; k++) {
    const size = rng.range(0.03, 0.058);
    add(
      sphere,
      [rng.next(), rng.range(1.4, 2.3), size, (k + 0.5) / BUBBLES],
      [rng.range(-0.06, 0.12), rng.range(-0.08, 0.08), rng.range(0.22, 0.4), 0],
      [rng.range(-0.05, 0.08), rng.range(-0.01, 0.03), rng.range(-0.14, 0.14)],
      (p, out) => {
        out.set(C.bubble).lerp(_c.set(C.bubbleDeep), smoothstep(0.2, -1, p.y) * 0.7);
        // A baked glint.
        out.lerp(_c.set(0xffffff), smoothstep(0.55, 0.8, -0.5 * p.x + 0.6 * p.y + 0.6 * p.z));
      },
    );
  }
  // "Z"s: three bars each, in the XY plane.
  const bar = new BoxGeometry(1, 0.24, 0.16);
  const glyph: BufferGeometry[] = [];
  glyph.push(bar.clone().translate(0, 0.5, 0), bar.clone().translate(0, -0.5, 0));
  const diag = new BoxGeometry(1.25, 0.22, 0.16);
  diag.rotateZ(Math.atan2(1, 0.85));
  glyph.push(diag);
  for (let k = 0; k < ZEDS; k++) {
    for (const piece of glyph) {
      add(
        piece,
        [k * 0.5, 3.2, 0.1 - 0.015 * k, (k + 0.5) / ZEDS],
        [0.22 + 0.05 * k, 0.06, 0.5, 1],
        [-0.1 - 0.04 * k, 0.24, 0.06],
        (p, out) => out.set(C.zed).lerp(_c.set(C.zedEdge), smoothstep(0.03, 0.08, Math.abs(p.z)) * 0.6),
      );
    }
  }
  const merged = mergeAll(parts);
  sphere.dispose();
  bar.dispose();
  diag.dispose();
  glyph.forEach((g) => g.dispose());
  parts.forEach((g) => g.dispose());
  return merged;
}

function mergeAll(parts: BufferGeometry[]): BufferGeometry {
  const names = Object.keys(parts[0]!.attributes);
  const out = new BufferGeometry();
  let total = 0;
  for (const g of parts) total += g.attributes.position!.count;
  for (const name of names) {
    const size = parts[0]!.attributes[name]!.itemSize;
    const data = new Float32Array(total * size);
    let offset = 0;
    for (const g of parts) {
      const attr = g.attributes[name]!;
      for (let i = 0; i < attr.count; i++) for (let s = 0; s < size; s++) data[(offset + i) * size + s] = attr.getComponent(i, s);
      offset += attr.count;
    }
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  const index: number[] = [];
  let base = 0;
  for (const g of parts) {
    const idx = g.index!;
    for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i));
    base += g.attributes.position!.count;
  }
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}

/** A cartoon puff: a cluster of soft blobs, its front along +X. */
function buildPuff(): BufferGeometry {
  const rng = new Random(808);
  const parts: BufferGeometry[] = [];
  const blob = new IcosahedronGeometry(1, 2);
  blob.deleteAttribute("uv");
  const add = (at: Vector3, r: number) => {
    const g = mergeVertices(blob.clone());
    g.computeVertexNormals();
    g.scale(r, r * 0.92, r);
    g.translate(at.x, at.y, at.z);
    const n = g.attributes.position!.count;
    const col = new Float32Array(n * 3);
    const c = new Color();
    for (let i = 0; i < n; i++) {
      const y = g.attributes.position!.getY(i);
      c.set(C.puffDeep).lerp(_c.set(C.puff), smoothstep(-0.15, 0.12, y));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new BufferAttribute(col, 3));
    parts.push(g);
  };
  add(new Vector3(0.12, 0, 0), 0.13);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rng.range(-0.2, 0.2);
    add(new Vector3(0.06 + rng.range(-0.03, 0.03), Math.sin(a) * 0.12, Math.cos(a) * 0.12), rng.range(0.07, 0.1));
  }
  add(new Vector3(0.24, 0.03, -0.02), 0.085);
  add(new Vector3(-0.02, -0.02, 0.03), 0.07);
  const merged = mergeAll(parts);
  merged.computeVertexNormals();
  blob.dispose();
  parts.forEach((g) => g.dispose());
  return merged;
}

/** A stripy sock, toe first along +X. */
function buildSock(): BufferGeometry {
  const geo = new Geo();
  const curve = new CatmullRomCurve3([new Vector3(-0.02, 0.11, 0), new Vector3(-0.02, 0.04, 0), new Vector3(0.01, -0.005, 0), new Vector3(0.06, -0.02, 0), new Vector3(0.1, -0.02, 0)]);
  const SEG = 24;
  const RAD = 10;
  const frames = curve.computeFrenetFrames(SEG, false);
  geo.grid(
    SEG,
    RAD,
    (i, j, p, c) => {
      const s = i / SEG;
      const a = (j / RAD) * Math.PI * 2;
      const r = 0.03 * (s > 0.92 ? Math.sqrt(Math.max(0, 1 - ((s - 0.92) / 0.08) ** 2)) : 1) * (1 + 0.15 * smoothstep(0.4, 0.6, s));
      const at = curve.getPointAt(s);
      p.copy(at).addScaledVector(frames.normals[i]!, Math.cos(a) * r).addScaledVector(frames.binormals[i]!, Math.sin(a) * r);
      const stripe = Math.floor(s * 9) % 2 === 0 && s < 0.55;
      c.set(stripe ? C.sockB : C.sockA);
      if (s > 0.85 || (s > 0.4 && s < 0.55 && Math.cos(a) < -0.2)) c.set(C.sockToe);
      if (s < 0.08) c.set(C.sockA).multiplyScalar(0.92);
    },
    { outward: (p) => p.clone().sub(new Vector3(0.02, 0.04, 0)) },
  );
  // The open cuff.
  const cuff = new TorusGeometry(0.03, 0.007, 6, 14);
  cuff.rotateX(Math.PI / 2);
  cuff.translate(-0.02, 0.11, 0);
  geo.mesh(cuff, null, C.sockA, () => info(0));
  cuff.dispose();
  return plainGeometry(geo.build());
}

/** A big coat button. */
function buildButton(): BufferGeometry {
  const geo = new Geo();
  const disc = new CylinderGeometry(0.06, 0.06, 0.018, 20, 1);
  geo.mesh(disc, null, C.button, () => info(0));
  const rim = new TorusGeometry(0.056, 0.008, 6, 20);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, 0.009, 0);
  geo.mesh(rim, null, C.buttonRim, () => info(0));
  const hole = new CylinderGeometry(0.009, 0.009, 0.02, 8, 1);
  for (const [x, zz] of [
    [-0.017, -0.017],
    [0.017, -0.017],
    [-0.017, 0.017],
    [0.017, 0.017],
  ] as const) {
    geo.mesh(hole, new Matrix4().makeTranslation(x, 0.002, zz), C.buttonHole, () => info(0));
  }
  disc.dispose();
  rim.dispose();
  hole.dispose();
  return plainGeometry(geo.build());
}

function plainGeometry(g: BufferGeometry): BufferGeometry {
  for (const name of ["skinIndex", "skinWeight", "aDamage", "aChip", "aBend"]) g.deleteAttribute(name);
  return g;
}

// --- Materials ------------------------------------------------------------------------------

const DAMAGE_VERTEX_HEADER = /* glsl */ `
attribute vec4 aDamage;
attribute vec4 aChip;
attribute vec3 aBend;
uniform float uChip;
uniform float uWrinkle;
uniform float uDroop;
varying vec4 vDamage;
`;

/** Before skinning: chipped bits break off, the skin creases, the lid and leaves droop. */
const DAMAGE_VERTEX = /* glsl */ `
{
  float pcBroken = smoothstep(aChip.w, aChip.w + 0.05, uChip);
  transformed = mix(transformed, aChip.xyz, pcBroken);
  transformed += normal * aDamage.y * uWrinkle;
  transformed += aBend * uDroop;
  vDamage = aDamage;
}
`;

const DAMAGE_FRAGMENT_HEADER = /* glsl */ `
uniform float uSpots;
uniform float uBrown;
uniform float uGloss;
uniform vec3 uSpotColor;
uniform vec3 uBrownColor;
varying vec4 vDamage;
`;

/** Blemishes spread from the spottiest places, leaves brown from their tips. */
const DAMAGE_COLOR = /* glsl */ `
{
  float pcSpot = smoothstep(1.0 - vDamage.x, 1.06 - vDamage.x, uSpots) * step(0.001, vDamage.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSpotColor, pcSpot * 0.82);
  float pcBrown = smoothstep(1.0 - vDamage.z, 1.2 - vDamage.z, uBrown) * step(0.001, vDamage.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, uBrownColor * (0.75 + 0.5 * diffuseColor.g), pcBrown);
}
`;

/** A crisp cartoon highlight that makes the urn, the lip and the nectar look wet and glossy. */
const GLOSS_FRAGMENT = /* glsl */ `
{
  vec3 pcN = normalize(normal);
  float pcD = dot(pcN, normalize(vec3(-0.38, 0.62, 0.69)));
  float pcSoft = pow(saturate(pcD), 26.0);
  float pcCrisp = smoothstep(0.93, 0.955, pcD);
  outgoingLight += vec3(1.0, 0.97, 0.93) * (pcSoft * 0.3 + pcCrisp * 0.42) * vDamage.w * uGloss;
}
`;

interface DamageUniforms {
  uChip: { value: number };
  uWrinkle: { value: number };
  uDroop: { value: number };
  uSpots: { value: number };
  uBrown: { value: number };
  uGloss: { value: number };
  uSpotColor: { value: Color };
  uBrownColor: { value: Color };
}
type PitcherMaterial = MeshToonMaterial & { readonly damage: DamageUniforms };

function pitcherMaterial(): PitcherMaterial {
  const material = cartoon({ vertexColors: true, rim: 0.3 });
  const damage: DamageUniforms = {
    uChip: { value: 0 },
    uWrinkle: { value: 0 },
    uDroop: { value: 0 },
    uSpots: { value: 0 },
    uBrown: { value: 0 },
    uGloss: { value: 1 },
    uSpotColor: { value: BLEMISH.clone() },
    uBrownColor: { value: BROWN.clone() },
  };
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    Object.assign(shader.uniforms, damage);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${DAMAGE_VERTEX_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${DAMAGE_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${DAMAGE_FRAGMENT_HEADER}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${DAMAGE_COLOR}`)
      .replace("#include <opaque_fragment>", `${GLOSS_FRAGMENT}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "cartoon-v1|none|pitcher-v1";
  return Object.assign(material, { damage });
}

const BUBBLE_VERTEX_HEADER = /* glsl */ `
attribute vec4 aB1;
attribute vec4 aB2;
attribute vec3 aStart;
uniform float uTime;
uniform float uAmount;
uniform float uZed;
`;

/**
 * Each bubble (or "Z") rides its own loop: it swells up from the lip, drifts
 * up wobbling, then pops. aB1 = (phase, period, size, threshold), aB2 =
 * (drift x, drift z, rise, kind).
 */
const BUBBLE_VERTEX = /* glsl */ `
{
  float bCyc = fract(uTime / aB1.y + aB1.x);
  float bOn = aB2.w > 0.5 ? step(aB1.w, uZed) : step(aB1.w, uAmount);
  float bGrow = smoothstep(0.0, 0.22, bCyc);
  float bPop = aB2.w > 0.5 ? 1.0 - smoothstep(0.7, 1.0, bCyc) : 1.0 - smoothstep(0.9, 0.98, bCyc);
  float bSwell = aB2.w > 0.5 ? 1.0 : 1.0 + 0.45 * smoothstep(0.7, 0.92, bCyc);
  float bSize = aB1.z * bGrow * bPop * bSwell * bOn;
  vec3 bPath = vec3(aB2.x * bCyc + 0.025 * sin(bCyc * 11.0 + aB1.x * 30.0), aB2.z * bCyc, aB2.y * bCyc + 0.02 * cos(bCyc * 9.0 + aB1.x * 17.0));
  float bTilt = aB2.w > 0.5 ? 0.25 * sin(bCyc * 6.0 + aB1.x * 5.0) : 0.0;
  vec3 bLocal = (transformed - aStart) / aB1.z;
  bLocal.xy = mat2(cos(bTilt), sin(bTilt), -sin(bTilt), cos(bTilt)) * bLocal.xy;
  transformed = bLocal * bSize + aStart + bPath;
}
`;

interface BubbleUniforms {
  uTime: { value: number };
  uAmount: { value: number };
  uZed: { value: number };
}
type BubbleMaterial = MeshToonMaterial & { readonly bubble: BubbleUniforms };

function bubbleMaterial(): BubbleMaterial {
  const material = cartoon({ vertexColors: true, rim: 0.45 });
  const bubble: BubbleUniforms = { uTime: { value: 0 }, uAmount: { value: 0 }, uZed: { value: 0 } };
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    Object.assign(shader.uniforms, bubble);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${BUBBLE_VERTEX_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${BUBBLE_VERTEX}`);
  };
  material.customProgramCacheKey = () => "cartoon-v1|none|pitcher-bubbles-v1";
  return Object.assign(material, { bubble });
}

// --- Shared assets ----------------------------------------------------------------------------

interface SharedAssets {
  soil: BufferGeometry;
  plant: BufferGeometry;
  bubbles: BufferGeometry;
  puff: BufferGeometry;
  items: BufferGeometry[];
  eyes: CartoonEyes;
  materials: { soil: MeshToonMaterial; plant: PitcherMaterial; items: MeshToonMaterial };
}

let shared: SharedAssets | null = null;

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = { soil: cartoon({ vertexColors: true, rim: 0.1 }), plant: pitcherMaterial(), items: cartoon({ vertexColors: true, rim: 0.3 }) };
  const eyes = new CartoonEyes({ centers: EYES, radius: EYE_R, faceAngle: EYE_FACE_ANGLE, lid: C.eyeLid, lash: C.lash, iris: C.iris }, materials.plant);
  // The eyelids share the plant's material (they fade with it), so they need its attributes.
  withQuietDamage((eyes.lidPivot.children[0] as Mesh).geometry);

  const geo = new Geo();
  buildBody(geo);
  buildPeristome(geo);
  buildTeeth(geo);
  buildThroat(geo);
  buildLid(geo);
  buildBrows(geo);
  buildTongue(geo);
  buildDrool(geo);
  buildTendril(geo);
  LEAVES.forEach((def, i) => buildLeaf(geo, def, i));
  // The eye whites ride the face bone.
  geo.mesh(eyes.scleraGeometry, PITCHER_REST, 0xffffff, () => info(B_FACE, 1.1));

  shared = {
    soil: soilMoundGeometry({ seed: 61, radius: 0.5 }),
    plant: geo.build(),
    bubbles: buildBubbles(),
    puff: buildPuff(),
    items: [buildSock(), buildButton()],
    eyes,
    materials,
  };
  return shared;
}

// --- Model -------------------------------------------------------------------------------------

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.78, happy: 0.36, focused: 0.95, surprised: 1, hurt: 0.08 };
/** Glances, in model space: the player, down the lane, a peek along the row, the sky. */
const LOOKS: readonly Vector3[] = [new Vector3(0.3, 0.45, 1), new Vector3(1, -0.05, 0.05), new Vector3(1, 0.1, 0.25), new Vector3(0.1, 0.2, 1), new Vector3(0.6, 0.8, 0.5)];
const DEFAULT_AIM = new Vector3(1.75, 0.85, 0);
/** Where the mouth parks over a zombie (relative to the aim point) and which way the face looks meanwhile. */
const HOLD_OFFSET = new Vector3(-0.3, 0.24, 0);
const FACE_HINT = new Vector3(0.05, 0.75, 0.66).normalize();
/** The mouth's centre (pitcher space): a little inside the opening. */
const MOUTH_AT = RIM_C.clone().addScaledVector(OPENING_N, -0.05);
const KEEL_AXIS = new Vector3(0.3, 0, 1).normalize();

const _v = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _look = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _qi = new Quaternion();
const _m = new Matrix4();
const _m2 = new Matrix4();
const _m3 = new Matrix4();
const _home = new Vector3();
const _homeQ = new Quaternion();
const _ctrl = new Vector3();

/** A lick of the lips. */
type TongueMove = { time: number; length: number } | null;

export class DevouringPitcherModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly plant: SkinnedMesh;
  private readonly skeleton: Skeleton;
  private readonly bones: Bone[];
  private readonly eyes: CartoonEyes;
  private readonly eyeFrame = new Group();
  private readonly mouth = new Object3D();
  private readonly bubbles: Mesh;
  private readonly puff: Mesh;
  private readonly leftover: Mesh;
  private readonly bubbleMat: BubbleMaterial;
  private readonly puffMat: MeshToonMaterial;
  private own: PitcherMaterial | null = null;
  private readonly sway: number;

  private alertAmount = 0;
  private hurtFlash = 0;
  private eyesAwake = true;
  private nextLook = 1.5;
  private tongue: TongueMove = null;
  private nextLick = 2.5 + Math.random() * 3;
  private peekTime = -1;
  private nextPeek = 5 + Math.random() * 5;
  private pokeTime = -1;
  private droolTime = 0;
  private digestSeen = false;
  private item = 0;
  private itemSpin = 0;
  private readonly aim = new Vector3().copy(DEFAULT_AIM);
  private readonly lungePos = new Vector3();
  private readonly lungeQuat = new Quaternion();
  private readonly pitcherQ = new Quaternion();
  private readonly pitcherP = new Vector3();
  private readonly itemFrom = new Vector3();
  private readonly itemVel = new Vector3();

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.deathDuration = 1.8;
    this.devourReach = REACH_SECONDS;
    this.burpDuration = BURP_SECONDS;
    const a = assets();
    this.root.name = "devouring-pitcher";
    this.sway = [0, 0.7, -0.5][variant % 3]!;

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    // --- The rig: the urn (body rings, rim, lid, face, tongue, drool), the tendril, the leaves.
    const bones: Bone[] = Array.from({ length: BONE_COUNT }, () => new Bone());
    const pitcher = bones[B_PITCHER]!;
    pitcher.position.copy(PITCHER_POS);
    pitcher.quaternion.copy(PITCHER_Q0);
    const rim = bones[B_RIM]!;
    rim.position.copy(RIM_C);
    rim.quaternion.copy(RIM_Q);
    RING_V.forEach((_, k) => {
      bones[B_RING + k]!.position.copy(RING_REST[k]!);
      pitcher.add(bones[B_RING + k]!);
    });
    const lid = bones[B_LID]!;
    lid.position.copy(LID_HINGE);
    lid.quaternion.copy(LID_Q0);
    const face = bones[B_FACE]!;
    face.position.copy(FACE_AT);
    BROWS.forEach((rest, k) => {
      bones[B_BROW[k]!]!.position.copy(rest.pos);
      rim.add(bones[B_BROW[k]!]!);
    });
    const tongue = bones[B_TONGUE]!;
    tongue.position.copy(TONGUE_AT);
    tongue.quaternion.copy(RIM_Q);
    const tip = bones[B_TONGUE_TIP]!;
    tip.position.set(TONGUE_TIP, 0, 0);
    tongue.add(tip);
    const drool = bones[B_DROOL]!;
    drool.position.copy(DROOL_AT);
    drool.quaternion.copy(PITCHER_Q0_INV);
    const drop = bones[B_DROP]!;
    drop.position.copy(DROOL_AT).add(_v.set(0, -DROOL_LEN, 0).applyQuaternion(PITCHER_Q0_INV));
    drop.quaternion.copy(PITCHER_Q0_INV);
    pitcher.add(rim, lid, face, tongue, drool, drop);
    rim.add(this.mouth);
    this.mouth.name = "mouth";
    this.mouth.position.copy(MOUTH_AT).sub(RIM_C).applyQuaternion(_q.copy(RIM_Q).invert());
    this.mouthMarker = this.mouth;
    this.muzzleMarker = this.mouth;
    const loose: Bone[] = [pitcher];
    for (let k = 0; k < TENDRIL_BONES; k++) {
      bones[B_TENDRIL + k]!.position.copy(TENDRIL_REST[k]!);
      loose.push(bones[B_TENDRIL + k]!);
    }
    LEAF_REST.forEach((rest, i) => {
      bones[B_LEAF + i]!.position.copy(rest.pos);
      bones[B_LEAF + i]!.quaternion.copy(rest.quat);
      loose.push(bones[B_LEAF + i]!);
    });
    bones.forEach((b, i) => (b.name = i === B_PITCHER ? "pitcher" : i === B_LID ? "lid" : i === B_FACE ? "face" : i === B_RIM ? "rim" : `bone-${i}`));
    this.bones = bones;

    this.plant = new SkinnedMesh(a.plant, a.materials.plant);
    this.plant.name = "plant";
    this.plant.castShadow = true;
    this.plant.receiveShadow = true;
    this.plant.add(...loose);
    this.plant.updateMatrixWorld(true);
    this.skeleton = new Skeleton(bones);
    this.plant.bind(this.skeleton);
    // Bones fling the urn about the lawn; skip culling rather than track bounds.
    this.plant.frustumCulled = false;

    // Eyes: on the face bone, in pitcher space.
    this.eyes = CartoonEyes.from(a.eyes, a.materials.plant);
    this.eyeFrame.name = "eyes";
    this.eyeFrame.position.copy(FACE_AT).negate();
    this.eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);
    face.add(this.eyeFrame);

    this.bubbleMat = bubbleMaterial();
    this.bubbles = new Mesh(a.bubbles, this.bubbleMat);
    this.bubbles.name = "bubbles";
    this.bubbles.frustumCulled = false;
    this.bubbles.visible = false;

    this.puffMat = cartoon({ vertexColors: true, rim: 0.4, transparent: true, opacity: 1 });
    this.puffMat.depthWrite = false;
    this.puff = new Mesh(a.puff, this.puffMat);
    this.puff.name = "puff";
    this.puff.visible = false;
    this.puff.renderOrder = 3;

    this.leftover = new Mesh(a.items[0], a.materials.items);
    this.leftover.name = "leftover";
    this.leftover.visible = false;
    this.leftover.castShadow = true;

    this.content.add(this.soil, this.plant, this.bubbles, this.puff, this.leftover);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  override playPlanting(): void {
    super.playPlanting();
    // Still a sleepy bud: eyes shut until it has puffed up.
    this.eyesAwake = false;
    this.eyes.autoBlink = false;
    this.eyes.baseOpenness = 0;
    this.eyes.settle();
  }

  lookAt(direction: Vector3): void {
    // Model space → the urn's own frame (the eyes ride it).
    this.eyes.lookAt(_look.copy(direction).applyQuaternion(_qi.copy(this.pitcherQ).invert()));
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterial();
  }

  protected override onPoke(): void {
    // Hic! A hiccup that pops the lid and lets out a tiny puff.
    this.pokeTime = 0;
    this.eyes.blink();
    this.tongue = null;
  }

  protected override onAlert(): void {
    // Ooh, food: a double blink and a lick of the lips.
    this.eyes.blink(true);
    this.tongue = { time: 0, length: 1 };
    this.nextLick = 2 + Math.random() * 2;
  }

  protected override onDevour(): void {
    this.digestSeen = false;
    this.tongue = null;
    this.peekTime = -1;
    this.pokeTime = -1;
    this.eyes.blink();
    this.aimAt(this.threat);
  }

  protected override onBurp(): void {
    this.item = (this.item + 1) % 2;
    this.itemSpin = Math.random() < 0.5 ? -1 : 1;
    this.leftover.geometry = assets().items[this.item]!;
  }

  protected override onHurt(): void {
    this.ownMaterial();
    this.hurtFlash = 1;
    this.eyes.blink();
    this.tongue = null;
  }

  protected override onDie(): void {
    this.ownMaterial();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
    this.tongue = null;
    this.digestSeen = false;
  }

  protected override onSettle(): void {
    this.eyes.settle();
  }

  private ownMaterial(): void {
    if (this.own) return;
    const shared = assets().materials.plant;
    const own = pitcherMaterial();
    this.content.traverse((node) => {
      const mesh = node as Mesh;
      if (mesh.isMesh && mesh.material === shared) mesh.material = own;
    });
    this.own = own;
  }

  /** Works out the dive: where the urn must be, and how it must turn, for its mouth to hang over the zombie. */
  private aimAt(target: Vector3 | null): void {
    const aim = this.aim.copy(target ?? DEFAULT_AIM);
    aim.set(Math.min(2.3, Math.max(0.8, aim.x)), Math.min(1.5, Math.max(0.35, aim.y)), Math.min(0.5, Math.max(-0.5, aim.z)));
    const hold = _v.copy(aim).add(HOLD_OFFSET);
    // World frame: the opening faces the zombie, the face looks up towards the player.
    const e1 = _v2.copy(aim).sub(hold).normalize();
    const e2 = _v3.copy(FACE_HINT).addScaledVector(e1, -FACE_HINT.dot(e1)).normalize();
    _m.makeBasis(e1, e2, _look.crossVectors(e1, e2));
    _q.setFromRotationMatrix(_m);
    // Pitcher frame: the opening's normal and the face direction.
    const l1 = _v2.copy(OPENING_N);
    const l2 = _v3.copy(X_AXIS).addScaledVector(l1, -X_AXIS.dot(l1)).normalize();
    _m.makeBasis(l1, l2, _look.crossVectors(l1, l2));
    _q2.setFromRotationMatrix(_m).invert();
    this.lungeQuat.copy(_q).multiply(_q2);
    this.lungePos.copy(hold).sub(_v2.copy(MOUTH_AT).applyQuaternion(this.lungeQuat));
  }

  protected pose(f: PlantFrame): void {
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;
    const d = f.death;
    const dt = f.dt;
    const live = d === 0;

    // --- Defeat: a startled jolt, it slumps and deflates, keels over, then sinks into the soil.
    const shock = d > 0 ? 1 - window01(d, 0.05, 0.14) : 0;
    const slump = easeInOutSine(window01(d, 0.08, 0.36));
    const keelRaw = window01(d, 0.36, 0.3);
    const keel = keelRaw < 1 ? keelRaw * keelRaw : 1 - 0.08 * Math.sin(window01(d, 0.66, 0.14) * Math.PI);
    const sink = Math.pow(window01(d, 0.7, 0.3), 2);
    const wilt = Math.max(f.wilt, slump * 0.85);
    const droop = Math.max(smoothstep(0.15, 0.9, f.wilt), slump);

    // --- Planting: the soil heaps up, the leaves unfurl, the tendril curls out, the urn inflates, the lid pops open.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.25), 2.2) : 1;
    const tendrilT = growing ? easeOutCubic(window01(g, 0.25, 0.55)) : 1;
    const inflateRaw = growing ? window01(g, 0.4, 0.75) : 1;
    const inflate = growing ? easeOutBack(inflateRaw, 2.4) : 1;
    const lidPop = growing ? easeOutBack(window01(g, 1.12, 0.32), 3.2) : 1;
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));

    const awake = (!growing || g > 1.2) && d < 0.45;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && live;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[0]!);
        this.nextLook = 1.6;
      }
    }
    if (growing && g >= 1.45 && g - dt < 1.45) this.tongue = { time: 0, length: 1.1 };

    // --- The meal: dive, slurp, snap shut, fly home, chew, digest.
    const tau = f.devour;
    const devouring = tau >= 0 && live;
    const R = this.devourReach;
    const snapAt = R + SWALLOW_PULL;
    const chewAt = snapAt + 0.45;
    const chewEnd = chewAt + CHEW_SECONDS;
    let lunge = 0;
    let crouch = 0;
    let holding = 0;
    let lidShut = 0;
    let landing = 0;
    let chewing = 0;
    let chewPhase = 0;
    let lumpV = 1;
    let lumpSize = 0;
    let swallowed = false;
    let digestPose = 0;
    if (devouring) {
      crouch = smoothstep(0, 0.07, tau) * (1 - smoothstep(0.07, 0.16, tau));
      const out = easeOutCubic(window01(tau, 0.06, R - 0.06));
      const back = easeInOutSine(window01(tau, snapAt + 0.06, 0.4));
      lunge = out * (1 - back);
      holding = tau >= R && tau < snapAt + 0.06 ? 1 : 0;
      lidShut = window01(tau, snapAt, 0.07);
      landing = tau > snapAt + 0.46 ? Math.exp(-(tau - snapAt - 0.46) * 7) * Math.sin(Math.min(Math.PI, (tau - snapAt - 0.46) * 14)) : 0;
      swallowed = tau >= snapAt;
      chewing = smoothstep(chewAt - 0.1, chewAt + 0.1, tau) * (1 - smoothstep(chewEnd - 0.25, chewEnd + 0.1, tau));
      chewPhase = (tau - chewAt) * Math.PI * 2 * 2.3;
      // The lump: a zombie-sized bulge that slides down the throat in two big gulps.
      const gulp1 = easeInOutSine(window01(tau, chewAt + 0.65, 0.3));
      const gulp2 = easeInOutSine(window01(tau, chewAt + 1.3, 0.3));
      lumpV = 0.97 - 0.1 * window01(tau, snapAt, 0.45) - 0.24 * gulp1 - 0.27 * gulp2;
      lumpSize = swallowed ? smoothstep(0, 0.1, tau - snapAt) * (1 - smoothstep(chewAt + 1.5, chewAt + 1.9, tau)) : 0;
      digestPose = smoothstep(chewEnd - 0.3, chewEnd + 0.5, tau);
    }
    if (f.digestion > 0) this.digestSeen = true;
    const fullness = swallowed ? (this.digestSeen ? 0.2 + 0.8 * f.digestion : 1) : 0;
    const belly = fullness * (devouring ? smoothstep(chewAt + 1.25, chewAt + 1.9, tau) : 0);
    // As digestion runs out, a burp starts to build: hics and wobbles.
    const brewing = digestPose * (this.digestSeen ? 1 - smoothstep(0.015, 0.09, f.digestion) : 0);

    // --- The burp: heave, BURP (lid flips, puff, a leftover pops out), then a satisfied sigh.
    const b = f.burp;
    const burping = b >= 0 && live;
    const heave = burping ? smoothstep(0, 0.24, b) * (1 - smoothstep(0.26, 0.32, b)) : 0;
    const burst = burping ? smoothstep(0.25, 0.32, b) * (1 - smoothstep(0.7, 1.2, b)) : 0;
    const afterglow = burping ? smoothstep(0.75, 1.0, b) * (1 - smoothstep(1.15, BURP_SECONDS, b)) : 0;
    const busy = Math.max(swallowed ? 1 : 0, burping ? 1 - smoothstep(0.9, 1.3, b) : 0);

    // --- Alert: leans out over the lane, lid wide, drooling (but not while it's busy eating).
    const alertTarget = f.alert && live && !swallowed && !burping ? 1 : 0;
    this.alertAmount = dt > 0 ? damp(this.alertAmount, alertTarget, 4, dt) : alertTarget;
    const alert = this.alertAmount * (1 - busy);

    // --- Little stories: a peek down the lane now and then, the poke hiccup.
    if (dt > 0 && m > 0 && live && !growing && !devouring && !burping && alert < 0.1) {
      this.nextPeek -= dt;
      if (this.nextPeek <= 0 && this.peekTime < 0) {
        this.peekTime = 0;
        this.nextPeek = 7 + Math.random() * 6;
        this.lookAt(LOOKS[1]!);
        this.nextLook = 2.2;
      }
    }
    let peek = 0;
    if (this.peekTime >= 0) {
      if (dt > 0) this.peekTime += dt;
      peek = smoothstep(0, 0.35, this.peekTime) * (1 - smoothstep(1.5, 2.0, this.peekTime));
      if (this.peekTime > 2.0) this.peekTime = -1;
    }
    let hic = 0;
    let hicPuff = -1;
    if (this.pokeTime >= 0) {
      if (dt > 0) this.pokeTime += dt;
      const p = this.pokeTime;
      hic = Math.sin(Math.min(1, p / 0.22) * Math.PI) * (1 - smoothstep(0.2, 0.3, p));
      hicPuff = p;
      if (p > 0.9) this.pokeTime = -1;
    }

    // --- The urn's pose at home.
    const flinch = Math.max(-0.5, Math.min(1.2, f.flinch));
    const breath = Math.sin(t * (1.9 - 0.5 * wilt)) * m;
    const sloshT = t * 1.7;
    const slosh = belly * Math.sin(sloshT) * (0.6 + 0.4 * m);
    const lean =
      LEAN0 +
      0.2 * alert +
      0.24 * peek +
      0.1 * Math.max(f.wilt, 0) -
      0.16 * flinch -
      0.14 * crouch -
      0.06 * digestPose +
      0.06 * burst -
      0.05 * heave +
      0.02 * breath +
      0.05 * slosh * 0.5 +
      0.12 * slump;
    const side = f.wobble * 0.16 + 0.05 * slosh + 0.03 * Math.sin(t * 0.7 + this.sway) * m + 0.08 * afterglow * Math.sin(b * 16) + (brewing > 0 ? 0.025 * brewing * Math.sin(t * 31) : 0) + (d > 0 ? Math.sin(t * 50) * 0.05 * shock : 0);
    const yaw = -FACE_YAW + 0.12 * alert + 0.15 * peek + 0.04 * Math.sin(t * 0.45 + this.sway) * m;
    _homeQ.setFromAxisAngle(Y_AXIS, yaw).multiply(_q.setFromAxisAngle(Z_AXIS, -lean)).multiply(_q2.setFromAxisAngle(X_AXIS, side));
    _home.copy(PITCHER_POS);
    _home.y += 0.09 * hic + 0.035 * burst + 0.02 * Math.max(0, landing);

    // The dive: an arc up and over onto the zombie, then back home.
    const P = this.pitcherP;
    const Q = this.pitcherQ;
    if (lunge > 0) {
      _ctrl.copy(_home).add(this.lungePos).multiplyScalar(0.5).add(_v.set(-0.15, 0.55, 0));
      const k = lunge;
      P.copy(_home).multiplyScalar((1 - k) * (1 - k)).addScaledVector(_ctrl, 2 * (1 - k) * k).addScaledVector(this.lungePos, k * k);
      // Suction: the urn wobbles as it slurps.
      if (holding > 0) P.y += 0.015 * Math.sin(tau * 45);
      Q.copy(_homeQ).slerp(this.lungeQuat, smoothstep(0, 0.85, k));
    } else {
      P.copy(_home);
      Q.copy(_homeQ);
    }
    if (keel > 0) {
      Q.premultiply(_q.setFromAxisAngle(KEEL_AXIS, keel * 1.32));
      P.addScaledVector(_v.set(-0.06, 0, 0.03), keel);
    }
    const pitcher = this.bones[B_PITCHER]!;
    pitcher.position.copy(P);
    pitcher.quaternion.copy(Q);
    // Squash and stretch (and the balloon-like inflate when planted).
    const sq = f.squash * 0.09 + 0.05 * crouch - 0.08 * hic - 0.06 * burst + 0.06 * heave + 0.07 * landing + 0.03 * slump;
    const grow = growing ? Math.max(0.04, 0.12 + 0.88 * inflate) : 1;
    const sY = grow * (1 - sq) * (1 - 0.18 * slump);
    const sXZ = grow * (1 + sq * 0.7) * (growing ? 1 + 0.12 * Math.sin(inflateRaw * Math.PI * 3) * (1 - inflateRaw) : 1);
    pitcher.scale.set(Math.max(0.02, sXZ), Math.max(0.02, sY), Math.max(0.02, sXZ));

    // --- Body rings: belly, lumps, chewing cheeks, sloshing, breathing, deflating.
    const munch = chewing * Math.max(0, Math.sin(chewPhase));
    const suck = holding * (0.5 + 0.5 * Math.sin(tau * 38));
    for (let k = 0; k < RING_V.length; k++) {
      const v = RING_V[k]!;
      const bw = Math.exp(-(((v - 0.38) / 0.24) ** 2));
      const cw = Math.exp(-(((v - 0.8) / 0.12) ** 2));
      const lump = lumpSize * Math.exp(-(((v - lumpV) / 0.15) ** 2));
      let radial =
        1 +
        0.012 * breath * bw +
        0.46 * belly * bw +
        0.06 * belly * cw +
        0.3 * lump +
        0.09 * munch * cw -
        0.07 * suck * bw +
        0.15 * heave * cw -
        0.06 * heave * bw +
        0.03 * slosh * bw -
        0.09 * f.wilt * bw -
        0.3 * slump * (0.6 + 0.4 * bw) +
        0.04 * brewing * cw * Math.max(0, Math.sin(t * 9));
      if (growing) radial *= 0.35 + 0.65 * smoothstep(0, 0.7 + 0.08 * k, inflateRaw);
      const ring = this.bones[B_RING + k]!;
      ring.position.copy(RING_REST[k]!);
      ring.position.x += 0.07 * belly * bw + 0.05 * lump;
      ring.position.z += 0.035 * belly * bw * Math.sin(sloshT - k * 0.8);
      ring.position.y *= 1 + 0.04 * belly - 0.05 * f.wilt;
      ring.scale.set(Math.max(0.05, radial), 1 + 0.06 * belly * bw - 0.05 * munch, Math.max(0.05, radial * (1 - 0.03 * belly)));
    }

    // --- Rim (the mouth): wide when hungry, slurping, burping; pinched as it gulps and chews.
    const gulp = devouring ? Math.exp(-(((tau - snapAt - 0.04) / 0.08) ** 2)) : 0;
    const mouthOpen =
      1 + 0.1 * alert + 0.12 * suck + 0.08 * holding - 0.14 * gulp - 0.08 * munch + 0.2 * burst + 0.05 * Math.sin(t * 2.3) * m * (1 - busy) * 0.3 - 0.05 * slump - 0.04 * f.wilt;
    const rim = this.bones[B_RIM]!;
    rim.position.copy(RIM_C);
    rim.position.y *= 1 + 0.03 * belly - 0.04 * f.wilt;
    rim.quaternion.copy(RIM_Q);
    rim.scale.set(mouthOpen, 1 + 0.08 * munch, mouthOpen * (1 + 0.04 * munch));

    // --- Lid: bobbing, wide when hungry, slammed shut while eating, rattling while digesting, flipped by the burp.
    let alpha = ALPHA_IDLE + 0.08 * Math.sin(t * 1.8 + this.sway) * m;
    if (this.tongue) alpha += 0.12 * Math.sin(Math.min(1, this.tongue.time / 0.9) * Math.PI);
    alpha += (ALPHA_ALERT - ALPHA_IDLE + 0.06 * Math.sin(t * 13) * m) * alert;
    alpha += 0.25 * peek;
    if (devouring) {
      const open = smoothstep(0, 0.1, tau);
      alpha += (ALPHA_GULP + 0.05 * Math.sin(tau * 40) * holding - alpha) * open;
      // Shut: munching while it chews, then a pot-lid rattle while it digests.
      const gurgle = Math.max(0, Math.sin(t * 2.4)) ** 6;
      const rattle = digestPose * (0.03 + 0.05 * gurgle * Math.abs(Math.sin(t * 38)) + 0.16 * brewing * Math.abs(Math.sin(t * 23)));
      const shut = 0.24 * munch + rattle - 0.03 * gulp;
      alpha += (shut - alpha) * lidShut;
    }
    if (burping) {
      const rattle = 0.04 + 0.1 * Math.abs(Math.sin(b * 56)) * heave;
      const up = easeOutBack(window01(b, 0.25, 0.14), 2.4);
      const down = easeInOutSine(window01(b, 0.8, 0.55));
      const burpAlpha = rattle + (ALPHA_BURP - rattle) * up;
      alpha = burpAlpha + (alpha - burpAlpha) * down;
    }
    if (hicPuff >= 0) {
      const p = hicPuff;
      alpha += 0.9 * Math.sin(Math.min(1, p / 0.16) * Math.PI) * (p < 0.16 ? 1 : 0) - 0.6 * (p > 0.16 && p < 0.42 ? Math.sin(((p - 0.16) / 0.26) * Math.PI) : 0);
    }
    alpha *= 1 - 0.6 * this.hurtFlash * this.hurtFlash;
    if (growing) alpha *= Math.max(0, lidPop);
    // A torn lid sags shut and hangs crooked; on defeat it flops right open.
    alpha = alpha * (1 - 0.32 * smoothstep(0.2, 0.9, f.wilt)) + 0.9 * slump;
    const lid = this.bones[B_LID]!;
    lid.position.copy(LID_HINGE_RIM).applyMatrix4(_m3.compose(rim.position, rim.quaternion, rim.scale));
    lid.quaternion
      .copy(LID_Q0)
      .multiply(_q.setFromAxisAngle(Z_AXIS, Math.max(-0.15, alpha)))
      .multiply(_q2.setFromAxisAngle(X_AXIS, 0.3 * droop + 0.25 * slump + 0.04 * Math.sin(t * 1.3) * m));

    // --- Face: rides the body rings; brows by mood.
    const face = this.bones[B_FACE]!;
    const a0 = this.bones[B_RING + FACE_SKIN.a]!;
    const a1 = FACE_SKIN.b < RING_V.length ? this.bones[B_RING + FACE_SKIN.b]! : rim;
    _v.copy(FACE_AT).sub(RING_REST[FACE_SKIN.a]!).multiply(a0.scale).add(a0.position);
    _v2.copy(FACE_AT).sub(FACE_SKIN.b < RING_V.length ? RING_REST[FACE_SKIN.b]! : RIM_C).multiply(a1.scale).add(a1.position);
    face.position.copy(_v).lerp(_v2, FACE_SKIN.wb);
    face.position.x += 0.012 * belly;
    const hurtish = f.mood === "hurt" ? 1 : 0;
    const sleepy = digestPose * (1 - brewing);
    BROWS.forEach((rest, k) => {
      const s = k === 0 ? -1 : 1;
      const bone = this.bones[B_BROW[k]!]!;
      // Eager when hungry: inner ends down. Worried when hurt: inner ends up. Sleepy: relaxed and low.
      let raise = 0.004 + 0.02 * shock + 0.016 * burst + 0.01 * (f.mood === "surprised" ? 1 : 0) - 0.008 * alert - 0.006 * sleepy + 0.012 * hurtish;
      let tilt = s * (0.12 - 0.42 * alert + 0.4 * hurtish + 0.28 * sleepy * 0.5 - 0.2 * chewing + 0.25 * burst);
      tilt -= s * 0.25 * f.wilt;
      raise -= 0.006 * f.wilt;
      bone.position.copy(rest.pos).addScaledVector(rest.up, raise);
      bone.quaternion.setFromAxisAngle(rest.normal, tilt);
      bone.scale.setScalar(1);
    });

    // --- Tongue: licks its lips; drool when a meal is near.
    this.updateTongue(f, alert, busy, live);
    this.updateDrool(f, alert, Q);

    // --- Tendril: stretches like a bungee cord between the rosette and the flying urn.
    _m.compose(P, Q, pitcher.scale);
    _m2.multiplyMatrices(_m, PITCHER_REST_INV);
    _q.copy(Q).multiply(_qi.copy(PITCHER_Q0).invert());
    const attach = _v2.copy(TENDRIL_REST[TENDRIL_BONES - 1]!).applyMatrix4(_m2);
    const stretch = smoothstep(0.12, 0.7, attach.distanceTo(TENDRIL_REST[TENDRIL_BONES - 1]!));
    const anchor = TENDRIL_REST[0]!;
    for (let k = 0; k < TENDRIL_BONES; k++) {
      const bone = this.bones[B_TENDRIL + k]!;
      const w = TENDRIL_FOLLOW[k]!;
      const s = TENDRIL_S[k]!;
      const rest = TENDRIL_REST[k]!;
      _v.copy(rest).applyMatrix4(_m2);
      bone.position.copy(rest).lerp(_v, w);
      // Pulled straight, with a little sag, when stretched.
      _v3.copy(anchor).lerp(attach, s);
      _v3.y += 0.12 * Math.sin(Math.PI * s) * (1 - stretch * 0.5);
      bone.position.lerp(_v3, stretch * 0.9 * Math.sin(Math.PI * Math.min(1, s * 1.05)) ** 0.5);
      bone.quaternion.identity().slerp(_q, w);
      // Planting: it grows out of the rosette towards the urn.
      const grown = growing ? smoothstep(s - 0.2, s, tendrilT * 1.2) : 1;
      bone.scale.setScalar(Math.max(0.02, grown * (1 - 0.3 * sink)));
      if (growing) bone.position.lerp(anchor, 1 - grown);
    }

    // --- Leaves: unfurl when planted, droop and curl as it wilts, flatten in defeat.
    LEAVES.forEach((def, i) => {
      const bone = this.bones[B_LEAF + i]!;
      bone.position.copy(LEAF_REST[i]!.pos);
      bone.quaternion.copy(LEAF_REST[i]!.quat);
      const unfurl = growing ? easeOutBack(window01(g, 0.08 + 0.06 * def.unfurl, 0.42), 1.8) : 1;
      const lift = (1 - unfurl) * 1.2 + 0.03 * Math.sin(t * 1.1 + i * 1.7) * m - 0.1 * wilt - 0.12 * slump + 0.08 * alert * (i === 0 ? 1 : 0) - 0.06 * belly;
      bone.quaternion.multiply(_q.setFromAxisAngle(Z_AXIS, lift));
      bone.scale.setScalar(Math.max(0.02, growing ? 0.3 + 0.7 * unfurl : 1));
    });

    // --- Sinking away at the end of the defeat animation.
    this.content.position.y = -0.45 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.55 * sink));

    // --- Effects: bubbles and Zs while digesting, the puff and the leftover when it burps.
    this.updateEffects(f, P, Q, pitcher.scale, rim, digestPose, fullness, brewing, burping, b, hicPuff);

    // --- Colour and damage.
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 5);
    if (this.own) {
      const dmg = this.own.damage;
      const hurt = Math.max(f.wilt, 0);
      dmg.uChip.value = Math.min(1, hurt * 1.05);
      dmg.uSpots.value = Math.max(smoothstep(0.04, 1, hurt) * 0.8, slump * 0.6);
      dmg.uWrinkle.value = Math.max(smoothstep(0.25, 1, hurt), slump);
      dmg.uDroop.value = Math.max(smoothstep(0.1, 0.85, hurt), slump);
      dmg.uBrown.value = Math.max(hurt * 1.12, slump * 1.2);
      dmg.uGloss.value = 1 - 0.65 * wilt;
      this.own.color.copy(WHITE).lerp(WILT_TINT, wilt * 0.85);
      const flash = this.hurtFlash * this.hurtFlash * 0.32;
      this.own.emissive.copy(WILT_GLOW).multiplyScalar(wilt * 1.3).add(_c.setRGB(flash, flash * 0.8, flash * 0.75));
    }

    // --- Eyes: hungry and wide, a happy squint while munching, drowsy while digesting, squeezed for the burp.
    const tired = 1 - 0.35 * f.wilt;
    let openness = MOOD_OPENNESS[f.mood] * (f.mood === "surprised" ? 1 : tired);
    if (alert > 0.3 && f.mood !== "hurt") openness = Math.max(openness, 0.95 * tired);
    if (devouring && !swallowed) openness = 1;
    if (swallowed) {
      const doze = 0.26 + 0.1 * Math.sin(t * 0.55) - 0.16 * smoothstep(0.35, 0.9, f.digestion) * (this.digestSeen ? 1 : 0);
      const target = chewing > 0.5 ? 0.22 : 0.3;
      openness = target + (Math.max(0.06, doze) - target) * digestPose;
      if (brewing > 0.3) openness = 0.6 + 0.2 * Math.sin(t * 17);
      if (f.mood === "hurt") openness = 0.08;
    }
    if (burping) {
      openness = b < 0.25 ? 0.75 : b < 0.75 ? 0.05 : 0.34;
    }
    if (hic > 0.2) openness = 1;
    const deathLids = d > 0 ? Math.max(0, 1 - slump * 1.3) * (1 + 0.3 * shock) : 1;
    this.eyes.baseOpenness = awake ? Math.min(1, openness * deathLids) : 0;
    const threat = devouring && !swallowed ? this.aim : this.threat;
    if (awake && threat && live && !swallowed) {
      // Eyes on the prize, from where the eyes are now.
      _v.copy(FACE_AT).applyQuaternion(Q).add(P);
      this.lookAt(_look.copy(threat).sub(_v));
      this.nextLook = 0.8;
    } else if (awake && m > 0 && live && dt > 0) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        const look = swallowed ? LOOKS[0]! : LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
        this.lookAt(_look.copy(look).add(_v.set(0, -0.6 * f.wilt - 0.4 * digestPose, 0)));
        this.nextLook = swallowed ? 3 + Math.random() * 3 : 1.8 + Math.random() * 3;
      }
    } else if (dt <= 0) {
      this.lookAt(LOOKS[0]!);
    }
    this.eyes.update(dt, Math.max(m, threat ? 1 : 0));
  }

  private updateTongue(f: PlantFrame, alert: number, busy: number, live: boolean): void {
    const tongue = this.bones[B_TONGUE]!;
    const tip = this.bones[B_TONGUE_TIP]!;
    let out = 0;
    let sweep = 0;
    const move = this.tongue;
    if (move && live) {
      if (f.dt > 0) move.time += f.dt;
      const k = move.time / (0.95 * move.length);
      out = smoothstep(0, 0.18, k) * (1 - smoothstep(0.8, 1, k));
      sweep = -0.6 + 1.2 * easeInOutSine(window01(k, 0.15, 0.65));
      if (k >= 1) this.tongue = null;
    } else if (live && busy < 0.5 && f.motion > 0 && f.dt > 0) {
      this.nextLick -= f.dt * (1 + 1.5 * alert);
      if (this.nextLick <= 0) {
        this.tongue = { time: 0, length: alert > 0.5 ? 0.8 : 1 };
        this.nextLick = 3.5 + Math.random() * 4;
      }
    }
    // Tucked inside, it pokes out over the front lip, the tip curling down over it, and sweeps along.
    tongue.position.copy(TONGUE_AT).addScaledVector(OPENING_N, -0.05 * (1 - out)).add(_v.set(Math.cos(TILT), -Math.sin(TILT), 0).multiplyScalar(0.07 * out - 0.04)).addScaledVector(OPENING_N, 0.025 * out);
    tongue.quaternion.copy(RIM_Q).multiply(_q.setFromAxisAngle(Y_AXIS, sweep * out)).multiply(_q2.setFromAxisAngle(Z_AXIS, -0.55 * (1 - out) + 0.12 * out));
    tongue.scale.setScalar(Math.max(0.02, 0.45 + 0.85 * out));
    tip.rotation.set(0, 0, -0.9 * out - 0.2);
  }

  private updateDrool(f: PlantFrame, alert: number, Q: Quaternion): void {
    const drool = this.bones[B_DROOL]!;
    const drop = this.bones[B_DROP]!;
    let length = 0;
    let size = 0;
    if (alert > 0.05 && f.death === 0) {
      if (f.dt > 0) this.droolTime += f.dt;
      // A string of nectar stretches down from the lip, then lets go.
      const cyc = (this.droolTime % 1.5) / 1.5;
      length = (0.02 + 0.16 * easeInOutSine(Math.min(1, cyc / 0.85))) * alert;
      size = alert * smoothstep(0, 0.3, cyc) * (cyc > 0.92 ? 0 : 1);
      if (cyc > 0.85) length *= 1 - smoothstep(0.85, 0.95, cyc);
    } else this.droolTime = 0;
    // Hangs straight down whatever the urn does.
    _qi.copy(Q).invert();
    const rim = this.bones[B_RIM]!;
    _m3.compose(rim.position, rim.quaternion, rim.scale);
    const at = _v.copy(DROOL_AT).applyMatrix4(_m.copy(RIM_M).invert().premultiply(_m3));
    drool.position.copy(at);
    drool.quaternion.copy(_qi);
    drool.scale.set(Math.max(0.02, size), Math.max(0.02, length / DROOL_LEN), Math.max(0.02, size));
    drop.position.copy(at).add(_v2.set(0, -length, 0).applyQuaternion(_qi));
    drop.quaternion.copy(_qi);
    drop.scale.setScalar(Math.max(0.02, size * (0.6 + 0.6 * Math.min(1, length / 0.12))));
  }

  private updateEffects(f: PlantFrame, P: Vector3, Q: Quaternion, pitcherScale: Vector3, rim: Bone, digestPose: number, fullness: number, brewing: number, burping: boolean, b: number, hicPuff: number): void {
    // Model-space transform of the rim: pitcher × rim.
    _m.compose(P, Q, pitcherScale);
    _m3.compose(rim.position, rim.quaternion, rim.scale);
    _m.multiply(_m3);
    const mouth = _v.set(0, 0.02, 0).applyMatrix4(_m);
    const normal = _v2.set(0, 1, 0).transformDirection(_m);

    // Bubbles burble out from under the lid's front edge; Zs drift up from the top.
    const bubbles = Math.max(0, digestPose * (0.25 + 0.75 * fullness) - 0.02) + brewing * 0.5;
    this.bubbles.visible = bubbles > 0.01 && f.death === 0;
    const bu = this.bubbleMat.bubble;
    bu.uTime.value = f.time;
    bu.uAmount.value = Math.min(1, bubbles);
    bu.uZed.value = digestPose * (1 - brewing) * (this.digestSeen ? smoothstep(0.08, 0.3, f.digestion) : 1);
    _v3.set(RIM_A * 0.85, 0.04, 0).applyMatrix4(_m);
    this.bubbles.position.copy(this.bubbles.visible ? _v3 : mouth);

    // The burp puff (or a little hiccup puff when poked).
    let puff = 0;
    let fade = 1;
    if (burping && b > 0.25) {
      const k = window01(b, 0.25, 0.55);
      puff = 0.3 + 1.3 * easeOutCubic(k);
      fade = 1 - smoothstep(0.45, 1.0, window01(b, 0.25, 0.85));
    } else if (hicPuff > 0.06 && hicPuff < 0.8) {
      const k = window01(hicPuff, 0.06, 0.6);
      puff = 0.2 + 0.4 * easeOutCubic(k);
      fade = 1 - smoothstep(0.4, 1, k);
    }
    this.puff.visible = puff > 0 && fade > 0.01;
    this.puff.position.copy(mouth).addScaledVector(normal, 0.05 + 0.32 * (puff > 0 ? (puff - 0.2) / 1.4 : 0));
    this.puff.quaternion.setFromUnitVectors(X_AXIS, normal);
    this.puff.scale.setScalar(Math.max(1e-3, puff));
    this.puffMat.opacity = fade;

    // The leftover: launched out of the mouth by the burp, bounces once, then fades into the lawn.
    const launch = 0.29;
    if (burping && b >= launch) {
      if (!this.leftover.visible) {
        this.itemFrom.copy(mouth);
        this.itemVel.set(0.55, 2.1, 0.32);
      }
      this.leftover.visible = true;
      const ground = 0.07;
      const G = 7;
      const s = b - launch;
      const vy = this.itemVel.y;
      const h = this.itemFrom.y - ground;
      const land = (vy + Math.sqrt(vy * vy + 2 * G * h)) / G;
      if (s < land) {
        this.leftover.position.copy(this.itemFrom).addScaledVector(this.itemVel, s);
        this.leftover.position.y -= 0.5 * G * s * s;
      } else {
        // One small bounce.
        const s2 = s - land;
        const vb = (G * land - vy) * 0.3;
        const hop = Math.max(0, vb * s2 - 0.5 * G * s2 * s2);
        this.leftover.position.copy(this.itemFrom).addScaledVector(this.itemVel, land + 0.4 * Math.min(s2, (2 * vb) / G));
        this.leftover.position.y = ground + hop;
      }
      const spin = Math.min(s, land) * 11 * this.itemSpin;
      this.leftover.rotation.set(spin * 0.4, spin * 0.3, spin);
      if (s > land) this.leftover.rotation.set(0, 0.6 * this.itemSpin, this.item === 0 ? 0.2 : 0);
      this.leftover.scale.setScalar(Math.max(1e-3, (0.6 + 0.4 * smoothstep(0, 0.1, s)) * (1 - smoothstep(BURP_SECONDS - 0.4, BURP_SECONDS - 0.02, b)) * 1.25));
    } else {
      this.leftover.visible = false;
      this.leftover.position.copy(mouth);
      this.leftover.rotation.set(0, 0, 0);
      this.leftover.scale.setScalar(1e-3);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.bubbleMat.dispose();
    this.puffMat.dispose();
    this.own?.dispose();
  }
}

/** Model-space bounds for picking (the urn and its rosette, and the lid above). */
const HIT_VOLUMES = [new Box3(new Vector3(-0.62, 0, -0.62), new Vector3(0.62, 0.95, 0.62)), new Box3(new Vector3(-0.42, 0.85, -0.42), new Vector3(0.45, 1.35, 0.42))];

export const DEVOURING_PITCHER: PlantSpecies = {
  id: "devouring-pitcher",
  name: "Devouring Pitcher",
  blurb: "A huge, hungry pitcher plant: it swallows a small zombie whole, then naps while it digests. BURP!",
  createModel: () => new DevouringPitcherModel(),
  fieldScale: FIELD_SCALE,
  combat: {
    maxHealth: 180,
    front: 0.89,
    devour: { range: 2.4, digest: 26 },
  },
  seed: { cost: 150, cooldown: 12 },
  hitVolumes: HIT_VOLUMES,
  portrait: {
    camera: new Vector3(1.85, 1.4, 1.95),
    target: new Vector3(0.08, 0.6, 0.06),
    fov: 32,
  },
};
