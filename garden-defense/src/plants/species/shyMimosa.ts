import {
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  type MeshToonMaterial,
  OctahedronGeometry,
  Quaternion,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
  Vector4,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { cartoon } from "../../render/materials.ts";
import { clamp01, easeInOutSine, easeOutBack, easeOutCubic, window01 } from "../../utils/easing.ts";
import { damp } from "../../utils/math.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { soilMoundGeometry } from "../parts/soil.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import type { PlantMood, PlantSpecies } from "../types.ts";

/**
 * SHY MIMOSA: a Mimosa pudica (sensitive plant) character.
 *
 * A bashful little shrub: a round, blushing face on a slim, rosy, prickly
 * stem, a skirt of feathery bipinnate fronds (four finger-like pinnae per
 * frond, each lined with tiny paired leaflets), two "hand" fronds at its
 * shoulders, and fluffy pink pom-pom flowers, one tucked on its head like a
 * hair bun and one nodding on a tall stalk behind it.
 *
 * Personality: timid and sweet. It glances about, peeks at the player and
 * looks away, and its leaflets shiver now and then. When a zombie comes near
 * it trembles and peeks out from behind its hands. When one bites, it snaps
 * every leaflet shut, frond by frond and pair by pair like the real plant,
 * drops its petioles, squeezes its eyes shut and hides its face behind its
 * folded hand-fronds while a shimmering pink-lilac bubble blooms around it
 * (the game sends out the shockwave). Then it reopens, slowly and nervously,
 * pair by pair, peeking out between its fingers; fully open means ready.
 *
 * Damage is never shown as numbers: leaflets brown and drop off, fronds sag,
 * the pom-poms wilt. Defeat: it folds up completely and wilts into the soil.
 *
 * Draw calls: soil, body (stem, head, face, fronds' stalks, pom-poms: one
 * skinned mesh), leaflets (one skinned mesh on the same skeleton, folded in
 * the vertex shader), pupils and lids; plus the shield dome while it is up.
 */

const C = {
  stemBase: 0x7e3633,
  stem: 0xb0544a,
  stemTop: 0x86b24c,
  prickle: 0xe6b48c,
  prickleTip: 0x8a3324,
  hair: 0xf6f1e4,
  petiole: 0x6da643,
  petioleRed: 0xb05a48,
  pulvinus: 0xc8df78,
  rachis: 0x67a640,
  leaflet: 0x5cbc42,
  leafletLight: 0xa4dc66,
  leafletDeep: 0x3a8f30,
  leafletBase: 0xd6e68a,
  headBase: 0x5ca843,
  head: 0x92d668,
  headTop: 0x6ec04c,
  muzzle: 0xd8f2ae,
  cheek: 0xff7fa8,
  cheekLine: 0xe8517f,
  mouth: 0x5c1832,
  mouthLip: 0x84304a,
  tongue: 0xff8fb0,
  brow: 0x3f7d2e,
  lid: 0x8acd60,
  lash: 0x2b4720,
  iris: 0x8a4b80,
  pom: 0xff86c4,
  pomDeep: 0xd8418e,
  pomTip: 0xffd6ee,
  anther: 0xfff0a6,
  bract: 0x5e9e3a,
  peduncle: 0xa14d47,
} as const;

/** Wilting: a dry tan multiplies in, with a warm lift. */
const WILT_TINT = new Color(0xc8a26c);
const WILT_GLOW = new Color(0x2a1a06);
const LEAF_BROWN = new Color(0x9c7038);
/** The burst of light when it shelters: a warm pink-white glow from within. */
const FLASH = new Color(0xffd0ec);
const WHITE = new Color(0xffffff);
const _flash = new Color();
const _c1 = new Color();

// --- Layout (model space; the plant faces +X, the camera sits towards +Z and above) -------

/** Azimuth (from +X towards +Z) the face looks along: down the lane and towards the player. */
const FACE_AZ = 1.0;
const HEAD_Y = 0.45;
const HEAD_R = 0.18;
const HEAD_RY = 0.166;
/** The head tips its face up (radians) so it reads from the high game camera. */
const HEAD_TILT = 0.48;
const STEM0_Y = 0.02;
const STEM1_Y = 0.15;
const NECK_Y = 0.28;
const EYE_R = 0.068;
const EYE_DELTA = 0.44;
const EYE_EL = 0.1;
const EYE_FACE_ANGLE = 0.1;
const MOUTH_EL = -0.33;
const MOUTH_HALF = 0.2;
const BROW_EL = 0.76;
const CHEEK_DELTA = 0.66;
const CHEEK_EL = -0.17;
const GROW_SECONDS = 1.7;

const FACE_DIR = new Vector3(Math.cos(FACE_AZ), 0, Math.sin(FACE_AZ));
/** Horizontal axis across the face (the head's tilt axis). */
const FACE_SIDE = new Vector3(-Math.sin(FACE_AZ), 0, Math.cos(FACE_AZ));

type FrondRole = "hand" | "low" | "back";

interface FrondDef {
  /** Azimuth the frond reaches out along (from +X towards +Z). */
  readonly az: number;
  /** Height where it joins the stem. */
  readonly y: number;
  /** Petiole elevation above the horizontal (radians). */
  readonly rise: number;
  readonly petiole: number;
  readonly pinna: number;
  /** Pinna pitch relative to the petiole (negative: they level out). */
  readonly pitch: number;
  /** Leaflet pairs along each pinna. */
  readonly pairs: number;
  /** Spread of the four pinnae (1 = the default fan). */
  readonly fan: number;
  readonly role: FrondRole;
}

const FRONDS: readonly FrondDef[] = [
  // Hands: from the shoulders, reaching out either side of the face.
  { az: FACE_AZ - 1.4, y: 0.255, rise: 0.45, petiole: 0.15, pinna: 0.25, pitch: -0.5, pairs: 12, fan: 0.95, role: "hand" },
  { az: FACE_AZ + 1.4, y: 0.255, rise: 0.45, petiole: 0.15, pinna: 0.25, pitch: -0.5, pairs: 12, fan: 0.95, role: "hand" },
  // A low skirt.
  { az: 0.15, y: 0.1, rise: 0.62, petiole: 0.2, pinna: 0.3, pitch: -0.6, pairs: 14, fan: 1, role: "low" },
  { az: 1.6, y: 0.08, rise: 0.5, petiole: 0.19, pinna: 0.29, pitch: -0.5, pairs: 14, fan: 1, role: "low" },
  { az: 2.75, y: 0.11, rise: 0.62, petiole: 0.2, pinna: 0.3, pitch: -0.6, pairs: 14, fan: 1, role: "low" },
  { az: -1.2, y: 0.12, rise: 0.66, petiole: 0.2, pinna: 0.3, pitch: -0.6, pairs: 14, fan: 1, role: "low" },
  // Back: rising behind the head like a fan.
  { az: FACE_AZ + Math.PI - 0.8, y: 0.2, rise: 1.0, petiole: 0.22, pinna: 0.3, pitch: -0.55, pairs: 14, fan: 1.05, role: "back" },
  { az: FACE_AZ + Math.PI - 0.05, y: 0.22, rise: 1.18, petiole: 0.24, pinna: 0.3, pitch: -0.6, pairs: 14, fan: 1.05, role: "back" },
  { az: FACE_AZ + Math.PI + 0.8, y: 0.21, rise: 1.0, petiole: 0.22, pinna: 0.3, pitch: -0.55, pairs: 14, fan: 1.05, role: "back" },
];
const F = FRONDS.length;
/** Fold cascade order: fronds nearest the lane (the bite) snap shut first. */
const RANK: readonly number[] = (() => {
  const order = FRONDS.map((d, i) => ({ i, x: Math.cos(d.az) + (d.role === "hand" ? 0.6 : 0) })).sort((a, b) => b.x - a.x);
  const rank = new Array<number>(F).fill(0);
  order.forEach((o, r) => (rank[o.i] = r));
  return rank;
})();

const PINNAE = 4;
/** Pinna spread (radians) for each of the four pinnae: digitate, like fingers. */
const FAN = [-0.6, -0.2, 0.2, 0.6] as const;
/** Where along a pinna its bend bone sits. */
const PINNA_MID = 0.45;
const RACHIS_R = 0.0038;
/** Longest leaflet for a 0.23-long pinna. */
const LEAFLET_LEN = 0.054;
/** Leaflets lean towards the pinna tip by this much (radians). */
const LEAFLET_BETA = 0.34;
/** Width of the fold wave over a leaflet pair's order (shared with the shader). */
const FOLD_W = 0.18;
/** Seconds for the closing wave to run down one frond (tip to base, pinna by pinna). */
const CLOSE_SECONDS = 0.42;

/** The tall flower stalk behind the head, base first. */
const PED_AZ = FACE_AZ + Math.PI + 0.4;
const PED_POINTS = [
  [0.02, 0.18],
  [0.17, 0.33],
  [0.26, 0.6],
  [0.19, 0.86],
].map(([r, y]) => new Vector3(Math.cos(PED_AZ) * r!, y!, Math.sin(PED_AZ) * r!));
const PED_POM_R = 0.092;
const CROWN_POM_R = 0.104;

// Bone layout of the shared skeleton.
const B_STEM0 = 0;
const B_STEM1 = 1;
const B_NECK = 2;
const B_HEAD = 3;
const B_BROW = [4, 5] as const;
const B_MOUTH = [6, 7, 8] as const;
const B_CHEEK = [9, 10] as const;
const B_CROWN = 11;
const B_PED = [12, 13, 14] as const;
const B_FROND = 15;
const FROND_BONES = 2 + 2 * PINNAE;
const BONE_COUNT = B_FROND + F * FROND_BONES;
/** Frond bones: 0 the pulvinus (root), 1 the petiole's bend, 2 + 2j pinna j's base, 3 + 2j its bend. */
const frondBone = (frond: number, k: number) => B_FROND + frond * FROND_BONES + k;

// --- Small geometry helpers -------------------------------------------------------------

type Weights = [number, number, number, number, number, number];
const _w: Weights = [0, 0, 0, 0, 0, 0];

/**
 * Skin weights at position t of a jointed chain: each segment belongs to the
 * bone at its start, blending half-and-half with its neighbours at the joints.
 */
function chainWeights(t: number, joints: readonly number[], first: number, out: Weights): Weights {
  let k = 0;
  while (k < joints.length - 2 && t > joints[k + 1]!) k++;
  const a = joints[k]!;
  const b = joints[k + 1]!;
  const h = 0.45 * (b - a);
  const prev = k > 0 ? 0.5 * (1 - smoothstep(0, h, t - a)) : 0;
  const next = 0.5 * (1 - smoothstep(0, h, b - t));
  out[0] = first + Math.max(0, k - 1);
  out[1] = prev;
  out[2] = first + k;
  out[3] = 1 - prev - next;
  out[4] = first + k + 1;
  out[5] = next;
  return out;
}

/** Two-bone blend (a → b by `w`). */
function blend(a: number, b: number, w: number, out: Weights = _w): Weights {
  out[0] = a;
  out[1] = 1 - w;
  out[2] = b;
  out[3] = w;
  out[4] = a;
  out[5] = 0;
  return out;
}

/** Adds skinIndex/skinWeight from a per-vertex weight function (or one rigid bone). */
function skin(g: BufferGeometry, weights: (i: number, p: Vector3) => Weights | number): BufferGeometry {
  const pos = g.attributes.position!;
  const index = new Uint16Array(pos.count * 4);
  const weight = new Float32Array(pos.count * 4);
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const w = weights(i, p.fromBufferAttribute(pos, i));
    if (typeof w === "number") {
      index[i * 4] = w;
      weight[i * 4] = 1;
    } else {
      index.set([w[0], w[2], w[4], 0], i * 4);
      weight.set([w[1], w[3], w[5], 0], i * 4);
    }
  }
  g.setAttribute("skinIndex", new BufferAttribute(index, 4));
  g.setAttribute("skinWeight", new BufferAttribute(weight, 4));
  return g;
}

/** Colours every vertex of a geometry with a function of its position. */
function paint(g: BufferGeometry, fn: (p: Vector3, out: Color) => void): BufferGeometry {
  const pos = g.attributes.position!;
  const data = new Float32Array(pos.count * 3);
  const p = new Vector3();
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    fn(p.fromBufferAttribute(pos, i), c);
    data.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

/** Up-axis aligned to `dir`, positioned at `at`. */
function orient(dir: Vector3, at: Vector3, scale = new Vector3(1, 1, 1)): Matrix4 {
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
  return new Matrix4().compose(at, q, scale);
}

/** A tube with a tapering radius along a list of points (open ends). Rows carry their curve position in `rowT`. */
function taperedTube(points: readonly Vector3[], radius: (t: number) => number, segments: number, radial: number, color: (t: number, out: Color) => void): BufferGeometry {
  const curve = new CatmullRomCurve3([...points], false, "centripetal");
  const rows = segments + 1;
  const positions = new Float32Array(rows * radial * 3);
  const colors = new Float32Array(rows * radial * 3);
  const rowT = new Float32Array(rows * radial);
  const c = new Color();
  let normal = new Vector3();
  const tangent = new Vector3();
  const binormal = new Vector3();
  for (let i = 0; i < rows; i++) {
    const t = i / segments;
    const p = curve.getPointAt(t);
    curve.getTangentAt(t, tangent).normalize();
    if (i === 0) {
      const side = Math.abs(tangent.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
      normal = new Vector3().crossVectors(side, tangent).normalize();
    } else {
      normal.sub(tangent.clone().multiplyScalar(normal.dot(tangent))).normalize();
    }
    binormal.crossVectors(tangent, normal).normalize();
    const r = radius(t);
    color(t, c);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const k = (i * radial + j) * 3;
      positions[k] = p.x + (normal.x * Math.cos(a) + binormal.x * Math.sin(a)) * r;
      positions[k + 1] = p.y + (normal.y * Math.cos(a) + binormal.y * Math.sin(a)) * r;
      positions[k + 2] = p.z + (normal.z * Math.cos(a) + binormal.z * Math.sin(a)) * r;
      colors.set([c.r, c.g, c.b], k);
      rowT[i * radial + j] = t;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      index.push(a, b, a + radial, b, b + radial, a + radial);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(positions, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.userData.rowT = rowT;
  return g;
}

/** Merges a primitive's seams so it shades smooth, with normals from its centre. */
function smoothSolid(g: BufferGeometry): BufferGeometry {
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  const merged = mergeVertices(g);
  merged.computeVertexNormals();
  return merged;
}

// --- The rig ---------------------------------------------------------------------------------

function stemRadius(y: number): number {
  return 0.032 - 0.008 * clamp01(y / 0.4);
}

/** A frond's bind frame: local Y along the petiole, X across it, Z its upper face. */
function frondFrame(def: FrondDef): { attach: Vector3; l: Vector3; f: Vector3; n: Vector3; q: Quaternion } {
  const out = new Vector3(Math.cos(def.az), 0, Math.sin(def.az));
  const attach = out.clone().multiplyScalar(stemRadius(def.y) * 0.75).setY(def.y);
  const f = new Vector3(Math.cos(def.az) * Math.cos(def.rise), Math.sin(def.rise), Math.sin(def.az) * Math.cos(def.rise));
  const l = new Vector3(-Math.sin(def.az), 0, Math.cos(def.az));
  const n = new Vector3().crossVectors(l, f);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(l, f, n));
  return { attach, l, f, n, q };
}

function frondParent(def: FrondDef): number {
  if (def.role === "hand") return B_NECK;
  return def.y < STEM1_Y ? B_STEM0 : B_STEM1;
}

const BONE_Y: Record<number, number> = { [B_STEM0]: STEM0_Y, [B_STEM1]: STEM1_Y, [B_NECK]: NECK_Y };

/**
 * Hands up: the hand fronds swing in front of the face (in their parent's
 * frame), petioles reaching forward and up so the folded pinnae screen it.
 */
const COVER: readonly Quaternion[] = FRONDS.map((def) => {
  if (def.role !== "hand") return new Quaternion();
  const fr = frondFrame(def);
  const target = new Vector3(0, HEAD_Y - 0.06, 0).addScaledVector(FACE_DIR, 0.26).addScaledVector(FACE_SIDE, Math.sign(Math.sin(def.az - FACE_AZ)) * 0.035);
  const f = target.sub(fr.attach).normalize();
  // The leaf plane faces the face: upper sides (where the leaflets fold to) towards it.
  const n = FACE_DIR.clone().negate();
  n.addScaledVector(f, -n.dot(f)).normalize();
  const l = new Vector3().crossVectors(f, n).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(l, f, n));
});

/** Hand pose details while covering: petiole bend, pinna pitch and spread. */
const COVER_BEND = 0.75;
const COVER_PITCH = 0.25;
const COVER_FAN = 0.6;

/** Face features (head space; head centre at the origin, face towards FACE_AZ). */
function headPoint(az: number, el: number, out: Vector3): Vector3 {
  const ce = Math.cos(el);
  const se = Math.sin(el);
  const d = fromFace(az);
  // Chubby cheeks, a slightly flattened crown and a tucked-in chin.
  const cheek = 0.05 * Math.exp(-(((Math.abs(d) - 0.62) / 0.4) ** 2) - ((el + 0.18) / 0.38) ** 2);
  const rh = HEAD_R * (1 + cheek - 0.06 * Math.max(0, se) ** 2 - 0.05 * Math.max(0, -se) ** 3);
  return out.set(rh * ce * Math.cos(az), HEAD_RY * se * (1 - 0.04 * Math.max(0, se) ** 4), rh * ce * Math.sin(az));
}

const _ha = new Vector3();
const _hb = new Vector3();

function headNormal(az: number, el: number, out: Vector3): Vector3 {
  const e = 1e-3;
  const elc = Math.max(-1.56, Math.min(1.56, el));
  headPoint(az + e, elc, _ha).sub(headPoint(az - e, elc, _hb));
  const dAz = _ha.clone();
  headPoint(az, elc + e, _ha).sub(headPoint(az, elc - e, _hb));
  return out.crossVectors(_ha, dAz).normalize();
}

/** Signed angle from the face direction. */
function fromFace(az: number): number {
  const d = az - FACE_AZ;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

interface SurfaceRest {
  pos: Vector3;
  normal: Vector3;
  up: Vector3;
}

function surfaceRest(az: number, el: number): SurfaceRest {
  const pos = headPoint(az, el, new Vector3());
  const normal = headNormal(az, el, new Vector3());
  const along = new Vector3(-Math.sin(az), 0, Math.cos(az));
  const up = new Vector3().crossVectors(normal, along).normalize();
  if (up.y < 0) up.negate();
  return { pos, normal, up };
}

/** Brows, left (−) then right (+) as the face sees it. */
const BROWS: readonly SurfaceRest[] = [-1, 1].map((side) => surfaceRest(FACE_AZ + side * (EYE_DELTA + 0.04), BROW_EL));
/** Mouth bones: left corner, middle, right corner. */
const MOUTH: readonly SurfaceRest[] = [-1, 0, 1].map((u) => surfaceRest(FACE_AZ + u * MOUTH_HALF, mouthCentre(u)));
const CHEEKS: readonly SurfaceRest[] = [-1, 1].map((side) => surfaceRest(FACE_AZ + side * CHEEK_DELTA, CHEEK_EL));
/** The crown pom-pom sits on top of the head, towards the back, like a hair bun with a flower in it. */
const CROWN = (() => {
  const az = FACE_AZ + 2.35;
  const el = 1.02;
  const rest = surfaceRest(az, el);
  rest.pos.addScaledVector(rest.normal, CROWN_POM_R * 0.62);
  return rest;
})();

/** The smile's centre line (elevation) across it, u = −1..1: the corners turn up. */
function mouthCentre(u: number): number {
  return MOUTH_EL + 0.07 * u * u;
}

function buildRig(): Bone[] {
  const bones: Bone[] = [];
  for (let i = 0; i < BONE_COUNT; i++) bones.push(new Bone());
  const at = (i: number, parent: number | null, x: number, y: number, z: number): Bone => {
    const b = bones[i]!;
    b.position.set(x, y, z);
    if (parent !== null) bones[parent]!.add(b);
    return b;
  };
  at(B_STEM0, null, 0, STEM0_Y, 0);
  at(B_STEM1, B_STEM0, 0, STEM1_Y - STEM0_Y, 0);
  at(B_NECK, B_STEM1, 0, NECK_Y - STEM1_Y, 0);
  at(B_HEAD, B_NECK, 0, HEAD_Y - NECK_Y, 0);
  BROWS.forEach((r, k) => at(B_BROW[k]!, B_HEAD, r.pos.x, r.pos.y, r.pos.z));
  MOUTH.forEach((r, k) => at(B_MOUTH[k]!, B_HEAD, r.pos.x, r.pos.y, r.pos.z));
  CHEEKS.forEach((r, k) => at(B_CHEEK[k]!, B_HEAD, r.pos.x, r.pos.y, r.pos.z));
  at(B_CROWN, B_HEAD, CROWN.pos.x, CROWN.pos.y, CROWN.pos.z);
  const [p0, p1, p2] = [PED_POINTS[0]!, PED_POINTS[1]!, PED_POINTS[3]!];
  at(B_PED[0], B_STEM1, p0.x, p0.y - STEM1_Y, p0.z);
  at(B_PED[1], B_PED[0], p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
  at(B_PED[2], B_PED[1], p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
  FRONDS.forEach((def, k) => {
    const fr = frondFrame(def);
    const parent = frondParent(def);
    const root = at(frondBone(k, 0), parent, fr.attach.x, fr.attach.y - BONE_Y[parent]!, fr.attach.z);
    root.quaternion.copy(fr.q);
    at(frondBone(k, 1), frondBone(k, 0), 0, def.petiole * 0.5, 0);
    for (let j = 0; j < PINNAE; j++) {
      const base = at(frondBone(k, 2 + 2 * j), frondBone(k, 1), 0, def.petiole * 0.5, 0);
      base.rotation.set(def.pitch, 0, FAN[j]! * def.fan, "ZXY");
      at(frondBone(k, 3 + 2 * j), frondBone(k, 2 + 2 * j), 0, def.pinna * PINNA_MID, 0);
    }
  });
  bones.forEach((b, i) => (b.name = i === B_HEAD ? "head" : i === B_NECK ? "neck" : `bone-${i}`));
  return bones;
}

/** Bind-pose world matrices of the rig (model space). */
function bindMatrices(): Matrix4[] {
  const bones = buildRig();
  const holder = new Group();
  holder.add(bones[B_STEM0]!);
  holder.updateMatrixWorld(true);
  return bones.map((b) => b.matrixWorld.clone());
}

// --- Body: stem, head, face, stalks, pom-poms -------------------------------------------------

function buildStem(b: PartBuilder, rng: Random): void {
  const top = NECK_Y + 0.1;
  const pts = [new Vector3(0, 0, 0), new Vector3(0.006, 0.12, -0.004), new Vector3(-0.003, 0.26, 0.004), new Vector3(0, top, 0)];
  const tube = taperedTube(pts, (t) => stemRadius(t * top), 16, 10, (t, out) => {
    out.set(C.stemBase).lerp(_c1.set(C.stem), smoothstep(0, 0.35, t)).lerp(_c1.set(C.stemTop), smoothstep(0.7, 0.98, t));
  });
  const joints = [STEM0_Y, STEM1_Y, NECK_Y, HEAD_Y];
  b.add(skin(tube, (_i, p) => chainWeights(p.y, joints, B_STEM0, _w)));
  // Little hooked prickles down the stem, pointing down and out.
  const prickle = new ConeGeometry(0.0065, 0.026, 4, 1, true);
  prickle.translate(0, 0.013, 0);
  for (let i = 0; i < 14; i++) {
    const y = 0.04 + (i / 13) * 0.23 + rng.range(-0.01, 0.01);
    const az = i * 2.4 + rng.range(-0.3, 0.3);
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const base = out.clone().multiplyScalar(stemRadius(y) * 0.85).setY(y);
    const dir = out.clone().multiplyScalar(0.8).setY(-0.55 + rng.range(-0.1, 0.1));
    const g = prickle.clone().applyMatrix4(orient(dir, base));
    paint(g, (p, c) => c.set(C.prickle).lerp(_c1.set(C.prickleTip), clamp01(p.distanceTo(base) / 0.026) ** 1.4));
    b.add(skin(g, () => chainWeights(y, joints, B_STEM0, _w)));
  }
  // Fine bristly hairs.
  const hair = new CylinderGeometry(0.0006, 0.0016, 1, 3, 1, true);
  hair.translate(0, 0.5, 0);
  for (let i = 0; i < 36; i++) {
    const y = 0.03 + rng.range(0, 0.27);
    const az = rng.range(0, Math.PI * 2);
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const base = out.clone().multiplyScalar(stemRadius(y) * 0.9).setY(y);
    const dir = out.clone().setY(rng.range(0.1, 0.6));
    const g = hair.clone().applyMatrix4(orient(dir, base, new Vector3(1, rng.range(0.014, 0.022), 1)));
    paint(g, (_p, c) => c.set(C.hair));
    b.add(skin(g, () => chainWeights(y, joints, B_STEM0, _w)));
  }
}

function headColor(az: number, el: number, out: Color): Color {
  const d = fromFace(az);
  out.set(C.headBase).lerp(_c1.set(C.head), smoothstep(-1.25, -0.5, el));
  out.lerp(_c1.set(C.headTop), smoothstep(0.55, 1.3, el) * 0.6);
  // A pale, soft muzzle round the mouth.
  const muzzle = Math.exp(-((d / 0.5) ** 2) - ((el - MOUTH_EL - 0.04) / 0.22) ** 2);
  out.lerp(_c1.set(C.muzzle), muzzle * 0.55);
  out.offsetHSL(0, 0, (valueNoise3(Math.cos(az) * 5, el * 5, Math.sin(az) * 5, 5) - 0.5) * 0.035);
  return out;
}

function buildHead(): BufferGeometry {
  const nAz = 36;
  const nEl = 22;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const c = new Color();
  const n = new Vector3();
  const p = new Vector3();
  for (let i = 0; i <= nEl; i++) {
    const el = -Math.PI / 2 + (Math.PI * i) / nEl;
    for (let j = 0; j < nAz; j++) {
      const az = (j / nAz) * Math.PI * 2;
      headPoint(az, el, p);
      headNormal(az, el, n);
      if (i === 0) n.set(0, -1, 0);
      if (i === nEl) n.set(0, 1, 0);
      positions.push(p.x, p.y + HEAD_Y, p.z);
      normals.push(n.x, n.y, n.z);
      headColor(az, el, c);
      colors.push(c.r, c.g, c.b);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < nEl; i++) {
    for (let j = 0; j < nAz; j++) {
      const a = i * nAz + j;
      const b = i * nAz + ((j + 1) % nAz);
      index.push(a, a + nAz, b, b, a + nAz, b + nAz);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  return skin(g, () => B_HEAD);
}

/** Mouth: a small, sweet open smile with a peek of tongue. Corners ride their own bones. */
function buildMouth(): BufferGeometry {
  const cols = 14;
  const rows = 4;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const weights: Weights[] = [];
  const c = new Color();
  const n = new Vector3();
  const p = new Vector3();
  for (let j = 0; j <= cols; j++) {
    const u = -1 + (2 * j) / cols;
    const top = mouthCentre(u) + 0.008;
    const open = 0.075 * Math.pow(Math.max(0, 1 - u * u), 0.7) + 0.014;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      const el = top - open * v;
      const az = FACE_AZ + u * MOUTH_HALF;
      headPoint(az, el, p);
      headNormal(az, el, n);
      p.addScaledVector(n, 0.0035);
      positions.push(p.x, p.y + HEAD_Y, p.z);
      normals.push(n.x, n.y, n.z);
      const edge = Math.max(smoothstep(0.7, 1, Math.abs(u)), i === 0 || i === rows ? 1 : 0);
      c.set(C.mouth);
      c.lerp(_c1.set(C.tongue), Math.exp(-((u / 0.5) ** 2)) * smoothstep(0.45, 1, v) * 0.85);
      c.lerp(_c1.set(C.mouthLip), edge * 0.5);
      colors.push(c.r, c.g, c.b);
      // Left corner, middle, right corner.
      const wl = Math.max(0, -u) ** 1.6;
      const wr = Math.max(0, u) ** 1.6;
      weights.push([B_MOUTH[0], wl, B_MOUTH[1], 1 - wl - wr, B_MOUTH[2], wr]);
    }
  }
  const index: number[] = [];
  const stride = rows + 1;
  for (let j = 0; j < cols; j++) {
    for (let i = 0; i < rows; i++) {
      const a = j * stride + i;
      const b = a + stride;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Face outwards whatever the winding came out as.
  const test = new Vector3().fromBufferAttribute(g.attributes.normal!, Math.floor(cols / 2) * stride + 2);
  if (test.dot(headNormal(FACE_AZ, MOUTH_EL, n)) < 0) {
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const tmp = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, tmp);
    }
  }
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  return skin(g, (i) => weights[i]!);
}

function buildBrows(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  BROWS.forEach((rest, k) => {
    const along = new Vector3().crossVectors(rest.up, rest.normal).normalize();
    const brow = new SphereGeometry(1, 12, 6);
    brow.scale(0.04, 0.0105, 0.009);
    // A soft arch, tapering towards the outer end.
    const pos = brow.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / 0.04;
      pos.setY(i, pos.getY(i) * (1 - 0.4 * Math.max(0, u * (k === 0 ? -1 : 1))) - 0.006 * u * u);
    }
    brow.computeVertexNormals();
    paint(brow, (_q, out) => out.set(C.brow));
    const m = new Matrix4().makeBasis(along, rest.up, rest.normal).setPosition(rest.pos.clone().addScaledVector(rest.normal, 0.006).setY(rest.pos.y + 0.0 + HEAD_Y));
    b.add(skin(brow.applyMatrix4(m), () => B_BROW[k]!));
  });
  return b.build();
}

/** Blushing cheeks: soft pink discs melting into the face, with three little shy strokes each. */
function buildCheeks(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  const headTone = new Color();
  CHEEKS.forEach((rest, k) => {
    const along = new Vector3().crossVectors(rest.up, rest.normal).normalize();
    const basis = new Matrix4().makeBasis(along, rest.up, rest.normal);
    const at = rest.pos.clone().addScaledVector(rest.normal, 0.0035);
    at.y += HEAD_Y;
    const az = FACE_AZ + (k === 0 ? -1 : 1) * CHEEK_DELTA;
    headColor(az, CHEEK_EL, headTone);
    const disc = new SphereGeometry(1, 16, 8);
    disc.scale(0.05, 0.034, 0.008);
    paint(disc, (p, out) => {
      const r = Math.hypot(p.x / 0.05, p.y / 0.034);
      out.set(C.cheek).lerp(headTone, smoothstep(0.45, 1, r));
    });
    disc.applyMatrix4(basis.clone().setPosition(at));
    b.add(skin(disc, () => B_CHEEK[k]!));
    for (let s = -1; s <= 1; s++) {
      const stroke = new SphereGeometry(1, 6, 3);
      stroke.scale(0.0026, 0.0115, 0.0025);
      stroke.rotateZ(-0.45);
      stroke.translate(s * 0.014, 0.002, 0.007);
      paint(stroke, (_p, out) => out.set(C.cheekLine));
      stroke.applyMatrix4(basis.clone().setPosition(at));
      b.add(skin(stroke, () => B_CHEEK[k]!));
    }
  });
  return b.build();
}

/**
 * A fluffy pom-pom flower head: a puffy core bristling with fine pink
 * filaments, each tipped with a pale anther. Centred at the origin.
 */
function pomPomGeometry(radius: number, filaments: number, seed: number): BufferGeometry {
  const rng = new Random(seed);
  const b = new PartBuilder();
  const core = new IcosahedronGeometry(radius * 0.64, 2);
  const pos = core.attributes.position!;
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const k = 1 + 0.22 * (valueNoise3(p.x * 70, p.y * 70, p.z * 70, seed) - 0.5);
    pos.setXYZ(i, p.x * k, p.y * k, p.z * k);
  }
  const puff = smoothSolid(core);
  paint(puff, (q, out) => out.set(C.pomDeep).lerp(_c1.set(C.pom), smoothstep(-radius * 0.5, radius * 0.6, q.y) * 0.7));
  b.add(puff);
  const filament = new CylinderGeometry(radius * 0.014, radius * 0.028, 1, 3, 1, true);
  filament.translate(0, 0.5, 0);
  const anther = new OctahedronGeometry(radius * 0.075, 0);
  const dir = new Vector3();
  for (let i = 0; i < filaments; i++) {
    const y = 1 - (2 * (i + 0.5)) / filaments;
    const r = Math.sqrt(1 - y * y);
    const phi = i * 2.39996 + rng.range(-0.2, 0.2);
    dir.set(Math.cos(phi) * r, y, Math.sin(phi) * r).add(new Vector3(rng.range(-0.12, 0.12), rng.range(-0.12, 0.12), rng.range(-0.12, 0.12))).normalize();
    const start = radius * 0.45;
    const length = radius * rng.range(0.55, 0.78);
    const base = dir.clone().multiplyScalar(start);
    const g = filament.clone().applyMatrix4(orient(dir, base, new Vector3(1, length, 1)));
    paint(g, (q, out) => out.set(C.pomDeep).lerp(_c1.set(C.pom), smoothstep(start, start + length * 0.5, q.length())).lerp(_c1.set(C.pomTip), smoothstep(start + length * 0.5, start + length, q.length())));
    b.add(g);
    const tip = dir.clone().multiplyScalar(start + length);
    b.add(anther.clone().applyMatrix4(new Matrix4().makeTranslation(tip.x, tip.y, tip.z)), { color: i % 3 === 0 ? C.anther : C.pomTip });
  }
  // Tiny green bracts underneath.
  for (let i = 0; i < 5; i++) {
    const bract = new ConeGeometry(radius * 0.11, radius * 0.45, 4);
    const a = (i / 5) * Math.PI * 2;
    const d = new Vector3(Math.cos(a) * 0.7, -0.75, Math.sin(a) * 0.7).normalize();
    b.add(bract.applyMatrix4(orient(d, d.clone().multiplyScalar(radius * 0.5))), { color: C.bract });
  }
  return b.build();
}

function buildPomPoms(b: PartBuilder, world: readonly Matrix4[]): void {
  const crown = pomPomGeometry(CROWN_POM_R, 130, 11);
  crown.applyMatrix4(new Matrix4().makeTranslation(CROWN.pos.x, CROWN.pos.y + HEAD_Y, CROWN.pos.z));
  b.add(skin(crown, () => B_CROWN));
  // The tall flower stalk behind the head, and its nodding pom-pom.
  const pts = PED_POINTS;
  const stalk = taperedTube(pts, (t) => 0.011 - 0.005 * t, 18, 6, (t, out) => out.set(C.peduncle).lerp(_c1.set(C.stemTop), smoothstep(0.6, 1, t) * 0.6));
  const joints = [0, 0.33, 1];
  const rowT = stalk.userData.rowT as Float32Array;
  b.add(skin(stalk, (i) => chainWeights(rowT[i]! * 0.999, joints, B_PED[0], _w)));
  const pom = pomPomGeometry(PED_POM_R, 110, 23);
  const at = new Vector3().setFromMatrixPosition(world[B_PED[2]]!);
  pom.applyMatrix4(new Matrix4().makeTranslation(at.x, at.y + PED_POM_R * 0.55, at.z));
  b.add(skin(pom, () => B_PED[2]));
}

/** Petioles, their swollen pulvini, the pinnae's rachises and a few hairs. */
function buildFrondStalks(b: PartBuilder, world: readonly Matrix4[], rng: Random): void {
  const hair = new CylinderGeometry(0.0005, 0.0013, 1, 3, 1, true);
  hair.translate(0, 0.5, 0);
  FRONDS.forEach((def, k) => {
    const root = world[frondBone(k, 0)]!;
    const rootBone = frondBone(k, 0);
    const midBone = frondBone(k, 1);
    const local = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(root);
    // Petiole: reddish at the base, green towards the pinnae.
    const petiole = taperedTube([local(0, 0, 0), local(0, def.petiole * 0.5, 0), local(0, def.petiole, 0)], (t) => 0.0075 - 0.0025 * t, 8, 5, (t, out) => {
      out.set(C.petioleRed).lerp(_c1.set(C.petiole), smoothstep(0.1, 0.6, t));
    });
    const rowT = petiole.userData.rowT as Float32Array;
    b.add(skin(petiole, (i) => blend(rootBone, midBone, smoothstep(0.3, 0.7, rowT[i]!))));
    // The pulvinus: the swollen hinge at the base that makes the leaf droop.
    const pulvinus = new SphereGeometry(1, 7, 4);
    pulvinus.scale(0.0115, 0.022, 0.0115);
    pulvinus.translate(0, 0.012, 0);
    paint(pulvinus, (p, out) => out.set(C.pulvinus).lerp(_c1.set(C.petioleRed), smoothstep(0.02, 0.034, p.y) * 0.5));
    b.add(skin(pulvinus.applyMatrix4(root), () => rootBone));
    // A knot where the pinnae spread.
    const knot = new SphereGeometry(0.0095, 6, 3);
    knot.translate(0, def.petiole, 0);
    b.add(skin(knot.applyMatrix4(root), () => midBone), { color: C.pulvinus });
    for (let j = 0; j < PINNAE; j++) {
      const m = world[frondBone(k, 2 + 2 * j)]!;
      const at = (y: number) => new Vector3(0, y, 0).applyMatrix4(m);
      const rachis = taperedTube([at(0), at(def.pinna * 0.5), at(def.pinna * 1.01)], (t) => 0.0042 - 0.002 * t, 6, 3, (t, out) => out.set(C.rachis).lerp(_c1.set(C.leafletDeep), t * 0.3));
      const rt = rachis.userData.rowT as Float32Array;
      b.add(skin(rachis, (i) => blend(frondBone(k, 2 + 2 * j), frondBone(k, 3 + 2 * j), smoothstep(0.3, 0.6, rt[i]!))));
    }
    // Bristly hairs along the petiole.
    for (let h = 0; h < 5; h++) {
      const t = rng.range(0.15, 0.95);
      const side = rng.range(0, Math.PI * 2);
      const out = new Vector3(Math.cos(side), 0, Math.sin(side));
      const base = local(out.x * 0.006, def.petiole * t, out.z * 0.006);
      const dir = local(out.x, 0.6, out.z).sub(local(0, 0, 0));
      const g = hair.clone().applyMatrix4(orient(dir, base, new Vector3(1, rng.range(0.011, 0.017), 1)));
      paint(g, (_p, c) => c.set(C.hair));
      b.add(skin(g, () => blend(rootBone, midBone, smoothstep(0.3, 0.7, t))));
    }
  });
}

// --- Leaflets ------------------------------------------------------------------------------

/** Per-leaflet tables (what the shader reads per vertex), for measuring the fold on the CPU. */
interface LeafletTables {
  close: Float32Array;
  open: Float32Array;
  shed: Float32Array;
  frond: Uint8Array;
}

/** Leaflet size along a pinna: shorter at the very base and the tip. */
function leafletEnvelope(t: number): number {
  return (0.6 + 0.4 * smoothstep(0.0, 0.3, t)) * (1 - 0.4 * smoothstep(0.72, 1.0, t));
}

/**
 * Every leaflet of every pinna in one geometry: a small, slightly cupped,
 * falcate blade (8 triangles). Each carries its hinge on the rachis, the axis
 * it folds about, its fold and reopening order, the damage level at which it
 * drops off, and its frond, so the vertex shader folds whole fronds pair by
 * pair from a few uniforms.
 */
function buildLeaflets(world: readonly Matrix4[]): { geometry: BufferGeometry; tables: LeafletTables } {
  let total = 0;
  for (const def of FRONDS) total += def.pairs * 2 * PINNAE;
  const V = 8;
  const positions = new Float32Array(total * V * 3);
  const colors = new Float32Array(total * V * 3);
  const hinges = new Float32Array(total * V * 4);
  const axes = new Float32Array(total * V * 3);
  const folds = new Float32Array(total * V * 4);
  const fronds = new Float32Array(total * V);
  const skinIndex = new Uint16Array(total * V * 4);
  const skinWeight = new Float32Array(total * V * 4);
  const index = new Uint16Array(total * 24);
  const tables: LeafletTables = { close: new Float32Array(total), open: new Float32Array(total), shed: new Float32Array(total), frond: new Uint8Array(total) };
  const rng = new Random(9001);
  const e = new Vector3();
  const n = new Vector3();
  const across = new Vector3();
  const h = new Vector3();
  const ef = new Vector3();
  const axis = new Vector3();
  const rot = new Matrix4();
  const pts = Array.from({ length: V }, () => new Vector3());
  const cols = Array.from({ length: V }, () => new Color());
  const green = new Color(C.leaflet);
  const light = new Color(C.leafletLight);
  const deep = new Color(C.leafletDeep);
  const pale = new Color(C.leafletBase);
  const TRIS = [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 5, 2, 5, 3, 3, 5, 6, 4, 7, 5, 5, 7, 6];
  let leaf = 0;
  FRONDS.forEach((def, k) => {
    for (let j = 0; j < PINNAE; j++) {
      const m = world[frondBone(k, 2 + 2 * j)]!;
      rot.extractRotation(m);
      const iBase = frondBone(k, 2 + 2 * j);
      const iMid = frondBone(k, 3 + 2 * j);
      for (let i = 0; i < def.pairs; i++) {
        const t = 0.08 + (0.89 * (i + 0.5)) / def.pairs;
        const len = LEAFLET_LEN * (def.pinna / 0.23) * leafletEnvelope(t) * rng.range(0.93, 1.06);
        const wid = len * 0.29;
        // Closing runs tip → base along each pinna, pinna after pinna; reopening base → tip, a little haphazardly.
        const closeOrder = 0.46 * (1 - t) + 0.09 * j + rng.range(0, 0.03);
        const openOrder = 0.48 * t + 0.06 * ((j + 2) % PINNAE) + rng.range(0, 0.12);
        const wMid = smoothstep(0.3, 0.6, t);
        for (const side of [-1, 1]) {
          // Damage level at which it drops: spread evenly, tip leaflets and the low skirt a little sooner.
          const shed = 0.05 + 0.9 * clamp01(0.72 * rng.next() + 0.28 * (1 - t) + (def.role === "low" ? -0.04 : 0.03));
          const phase = rng.next();
          e.set(side * Math.cos(LEAFLET_BETA), Math.sin(LEAFLET_BETA), 0.14).normalize();
          n.set(0, 0, 1).addScaledVector(e, -e.z).normalize();
          across.crossVectors(n, e).normalize().multiplyScalar(side); // towards the pinna tip
          h.set(side * RACHIS_R, t * def.pinna, 0);
          // Folded: standing up off the rachis and leaning towards the tip, face to face with its partner.
          ef.set(-side * 0.1, 0.55, 0.83).normalize();
          axis.crossVectors(e, ef).normalize();
          const angle = Math.acos(Math.max(-1, Math.min(1, e.dot(ef))));
          const cup = (v: number) => n.clone().multiplyScalar(0.22 * wid * Math.abs(v));
          const at = (u: number, v: number, half: number) => {
            const w = v > 0 ? half * 0.82 : half * 1.12;
            return h.clone().addScaledVector(e, u * len).addScaledVector(across, v * w).add(cup(v));
          };
          pts[0]!.copy(h).addScaledVector(e, 0.003);
          pts[1]!.copy(at(0.24, 1, wid * 0.38));
          pts[2]!.copy(at(0.24, 0, wid * 0.38));
          pts[3]!.copy(at(0.24, -1, wid * 0.38));
          pts[4]!.copy(at(0.66, 1, wid * 0.5));
          pts[5]!.copy(at(0.66, 0, wid * 0.5));
          pts[6]!.copy(at(0.66, -1, wid * 0.5));
          pts[7]!.copy(h).addScaledVector(e, len);
          // Colours: a pale pulvinule, a light midrib, deeper towards the tip, a little variety per leaflet.
          const tone = (rng.next() - 0.5) * 0.07 + (def.role === "low" ? -0.02 : 0.015);
          const hue = (rng.next() - 0.5) * 0.025;
          cols[0]!.copy(pale);
          cols[2]!.copy(green).lerp(light, 0.6);
          cols[5]!.copy(green).lerp(light, 0.45);
          cols[1]!.copy(green).lerp(light, 0.2);
          cols[3]!.copy(green).lerp(light, 0.1);
          cols[4]!.copy(green);
          cols[6]!.copy(green).lerp(deep, 0.15);
          cols[7]!.copy(green).lerp(deep, 0.55);
          for (const c of cols) c.offsetHSL(hue, 0, tone);
          // Wind so the front face is the upper (adaxial) side.
          const flip = new Vector3().subVectors(pts[1]!, pts[0]!).cross(new Vector3().subVectors(pts[2]!, pts[0]!)).dot(n) < 0;
          // To model space.
          const hingeW = h.clone().applyMatrix4(m);
          const axisW = axis.clone().applyMatrix4(rot).normalize();
          for (let v = 0; v < V; v++) {
            const o = leaf * V + v;
            const p = pts[v]!.applyMatrix4(m);
            positions.set([p.x, p.y, p.z], o * 3);
            colors.set([cols[v]!.r, cols[v]!.g, cols[v]!.b], o * 3);
            hinges.set([hingeW.x, hingeW.y, hingeW.z, angle], o * 4);
            axes.set([axisW.x, axisW.y, axisW.z], o * 3);
            folds.set([closeOrder, openOrder, shed, phase], o * 4);
            fronds[o] = k;
            skinIndex.set([iBase, iMid, 0, 0], o * 4);
            skinWeight.set([1 - wMid, wMid, 0, 0], o * 4);
          }
          for (let q = 0; q < TRIS.length; q += 3) {
            const a = leaf * V + TRIS[q]!;
            const b = leaf * V + TRIS[q + 1]!;
            const c = leaf * V + TRIS[q + 2]!;
            index.set(flip ? [a, c, b] : [a, b, c], leaf * 24 + q);
          }
          tables.close[leaf] = closeOrder;
          tables.open[leaf] = openOrder;
          tables.shed[leaf] = shed;
          tables.frond[leaf] = k;
          leaf++;
        }
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(positions, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setAttribute("aHinge", new BufferAttribute(hinges, 4));
  g.setAttribute("aAxis", new BufferAttribute(axes, 3));
  g.setAttribute("aFold", new BufferAttribute(folds, 4));
  g.setAttribute("aFrond", new BufferAttribute(fronds, 1));
  g.setAttribute("skinIndex", new BufferAttribute(skinIndex, 4));
  g.setAttribute("skinWeight", new BufferAttribute(skinWeight, 4));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return { geometry: g, tables };
}

/** CPU twin of the shader's fold: 0 open, 1 folded shut. */
function foldOf(closeOrder: number, openOrder: number, close: number, open: number): number {
  return smoothstep(closeOrder, closeOrder + FOLD_W, close) * (1 - smoothstep(openOrder, openOrder + FOLD_W, open));
}

// --- Materials ---------------------------------------------------------------------------------

/** A crisp toon highlight from the sun, for a glossy, freshly-watered look. */
const GLOSS_FRAGMENT = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  vec3 glN = normalize(normal);
  vec3 glH = normalize(directionalLights[0].direction + normalize(vViewPosition));
  float glS = pow(saturate(dot(glN, glH)), uGlossPower);
  outgoingLight += directionalLights[0].color * smoothstep(0.3, 0.7, glS) * uGloss;
}
#endif
`;

type Shader = Parameters<MeshToonMaterial["onBeforeCompile"]>[0];

function glossy(material: MeshToonMaterial, gloss: number, power: number, key: string, extra?: (shader: Shader) => void): MeshToonMaterial {
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    shader.uniforms.uGloss = { value: gloss };
    shader.uniforms.uGlossPower = { value: power };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGloss;\nuniform float uGlossPower;")
      .replace("#include <opaque_fragment>", `${GLOSS_FRAGMENT}\n#include <opaque_fragment>`);
    extra?.(shader);
  };
  material.customProgramCacheKey = () => `cartoon-v1|none|${key}`;
  return material;
}

const BODY_MATERIAL = () => glossy(cartoon({ vertexColors: true, rim: 0.26 }), 0.16, 40, "mimosa-body-v1");

const FOLD_HEADER = /* glsl */ `
attribute vec4 aHinge;
attribute vec3 aAxis;
attribute vec4 aFold;
attribute float aFrond;
uniform vec4 uFrond[MIMOSA_FRONDS];
uniform float uLeafTime;
uniform float uShed;
uniform vec3 uBrown;
float mmC;
float mmS;
float mmShed;
float mmBrown;
// Folds the leaflet about its hinge on the rachis. uFrond: (closing wave, reopening wave, quiver, droop).
void mimosaFoldSetup() {
  vec4 frond = uFrond[int(aFrond + 0.5)];
  float fold = smoothstep(aFold.x, aFold.x + ${FOLD_W.toFixed(3)}, frond.x) * (1.0 - smoothstep(aFold.y, aFold.y + ${FOLD_W.toFixed(3)}, frond.y));
  mmShed = smoothstep(aFold.z, aFold.z + 0.06, uShed);
  mmBrown = smoothstep(aFold.z - 0.2, aFold.z, uShed);
  float quiver = frond.z * sin(uLeafTime * 27.0 + aFold.w * 6.2831) * (0.05 + 0.55 * fold * (1.0 - fold));
  float open = 1.0 - fold;
  float angle = fold * aHinge.w - (frond.w + 0.45 * mmBrown) * open + quiver - mmShed * 1.6;
  mmC = cos(angle);
  mmS = sin(angle);
}
vec3 mimosaRotate(vec3 v) {
  return v * mmC + cross(aAxis, v) * mmS + aAxis * dot(aAxis, v) * (1.0 - mmC);
}
`;

const FOLD_POSITION = /* glsl */ `
transformed = aHinge.xyz + mimosaRotate(transformed - aHinge.xyz) * (1.0 - mmShed);
transformed.y -= mmShed * 0.14;
`;

interface FoldUniforms {
  uFrond: { value: Vector4[] };
  uLeafTime: { value: number };
  uShed: { value: number };
  uBrown: { value: Color };
}

const foldUniforms = (): FoldUniforms => ({
  uFrond: { value: FRONDS.map(() => new Vector4()) },
  uLeafTime: { value: 0 },
  uShed: { value: 0 },
  uBrown: { value: LEAF_BROWN.clone() },
});

type LeafletMaterial = MeshToonMaterial & { readonly fold: FoldUniforms };

/** Leaflets: double-sided cartoon blades, paler underneath, folded by the vertex shader (per plant). */
function leafletMaterial(fold: FoldUniforms): LeafletMaterial {
  const material = cartoon({ vertexColors: true, rim: 0.22, doubleSided: true });
  material.defines = { ...material.defines, MIMOSA_FRONDS: F };
  glossy(material, 0.1, 22, "mimosa-leaflets-v1", (shader) => {
    Object.assign(shader.uniforms, fold);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${FOLD_HEADER}`)
      .replace("#include <color_vertex>", "mimosaFoldSetup();\n#include <color_vertex>\n#ifdef USE_COLOR\nvColor.rgb = mix(vColor.rgb, uBrown * (0.8 + 0.4 * aFold.w), mmBrown * mmBrown * 0.9);\n#endif")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal = mimosaRotate(objectNormal);")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${FOLD_POSITION}`);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      "#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = diffuseColor.rgb * vec3(0.86, 0.97, 0.92) + vec3(0.05, 0.07, 0.06);",
    );
  });
  return Object.assign(material, { fold });
}

/** Shadows follow the fold too. */
function leafletDepthMaterial(fold: FoldUniforms): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.defines = { MIMOSA_FRONDS: F };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fold);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${FOLD_HEADER}`)
      .replace("#include <begin_vertex>", `mimosaFoldSetup();\n#include <begin_vertex>\n${FOLD_POSITION}`);
  };
  material.customProgramCacheKey = () => "mimosa-leaflet-depth-v1";
  return material;
}

// --- The shield ----------------------------------------------------------------------------------

/** Shield dome size (model units): radius and height. */
const DOME_R = 0.95;
const DOME_H = 1.12;

const DOME_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uHit;
uniform float uHitAge;
uniform vec3 uHitDir;
varying vec3 vLocal;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vec3 dir = normalize(position);
  float h = clamp(position.y, 0.0, 1.0);
  float az = atan(position.z, position.x);
  float d = acos(clamp(dot(dir, uHitDir), -1.0, 1.0));
  // A slow breathing ripple, and a dent where a bite lands with a ring running out from it.
  float wob = sin(h * 8.0 - uTime * 2.6 + sin(az * 3.0 + uTime * 0.8) * 1.4) * 0.012;
  float ring = exp(-pow((d - uHitAge * 1.8) / 0.16, 2.0)) * uHit;
  float dent = exp(-pow(d / 0.42, 2.0)) * uHit * uHit;
  vec3 p = position + normal * (wob + ring * 0.05 - dent * 0.12) * smoothstep(0.0, 0.2, h);
  vLocal = position;
  vNormalV = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const DOME_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAlpha;
uniform float uFlash;
uniform float uHit;
uniform float uHitAge;
uniform vec3 uHitDir;
uniform vec3 uPink;
uniform vec3 uLilac;
uniform vec3 uGlow;
varying vec3 vLocal;
varying vec3 vNormalV;
varying vec3 vViewPos;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec3 n = normalize(vNormalV);
  vec3 v = normalize(-vViewPos);
  float facing = abs(dot(n, v));
  float fres = pow(1.0 - facing, 2.2);
  vec3 dir = normalize(vLocal);
  float h = clamp(vLocal.y, 0.0, 1.0);
  float az = atan(vLocal.z, vLocal.x);
  // Soap-film shimmer: pink and lilac drifting over the bubble, whiter at the rim.
  float hue = 0.5 + 0.5 * sin(fres * 5.0 + h * 3.0 + az * 2.0 + uTime * 1.1);
  vec3 film = mix(uPink, uLilac, hue);
  film = mix(film, vec3(1.0, 0.96, 1.0), 0.3 * fres);
  // Gentle ripple bands rising up the dome.
  float band = sin(h * 20.0 - uTime * 3.2 + sin(az * 3.0 + uTime * 0.7) * 1.3);
  float ripple = smoothstep(0.55, 1.0, band) * (1.0 - 0.7 * h);
  // A lattice of soft petal-shaped scales, and sparkles twinkling across it.
  vec2 cell = vec2(az * 3.0, h * 7.0 + (mod(floor(az * 3.0), 2.0)) * 0.5);
  vec2 ci = floor(cell);
  vec2 cf = fract(cell) - 0.5;
  float scale = smoothstep(0.32, 0.5, length(cf * vec2(1.0, 1.4)));
  float rnd = hash12(ci);
  float tw = pow(max(0.0, sin(uTime * (2.0 + rnd * 3.0) + rnd * 40.0)), 18.0);
  float sparkle = tw * smoothstep(0.2, 0.0, length(cf)) * step(0.55, rnd);
  // A bite bounced off: a bright flash where it hit and a ring running out over the bubble.
  float d = acos(clamp(dot(dir, uHitDir), -1.0, 1.0));
  float ring = exp(-pow((d - uHitAge * 1.8) / 0.07, 2.0)) * uHit;
  float ring2 = exp(-pow((d - uHitAge * 1.1) / 0.05, 2.0)) * uHit * 0.6;
  float spot = exp(-pow(d / 0.2, 2.0)) * uHit * uHit;
  float base = smoothstep(0.14, 0.0, h);
  float a = 0.05 + 0.62 * fres + 0.12 * ripple + 0.07 * scale * (0.4 + fres) + 0.4 * base + 0.7 * sparkle;
  vec3 col = film * (0.65 + 0.8 * fres) + uGlow * (ripple * 0.35 + base * 0.6) + vec3(1.0) * sparkle * 1.2;
  col += mix(uPink, vec3(1.0), 0.55) * (ring + ring2) * 1.4 + vec3(1.0, 0.95, 1.0) * spot * 0.7;
  a += (ring + ring2) * 0.8 + spot * 0.35;
  // The bloom: the bubble fills with light as it opens.
  col += uGlow * uFlash * 1.6;
  a += uFlash * 0.5;
  if (!gl_FrontFacing) a *= 0.5;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

type DomeMaterial = ShaderMaterial & {
  readonly dome: {
    uTime: { value: number };
    uAlpha: { value: number };
    uFlash: { value: number };
    uHit: { value: number };
    uHitAge: { value: number };
    uHitDir: { value: Vector3 };
  };
};

function domeMaterial(): DomeMaterial {
  const dome = {
    uTime: { value: 0 },
    uAlpha: { value: 0 },
    uFlash: { value: 0 },
    uHit: { value: 0 },
    uHitAge: { value: 0 },
    uHitDir: { value: new Vector3(0.9, 0.4, 0.1).normalize() },
  };
  const material = new ShaderMaterial({
    uniforms: {
      ...dome,
      uPink: { value: new Color(0xff9fd0) },
      uLilac: { value: new Color(0xbfa6ff) },
      uGlow: { value: new Color(0xffd2f0) },
    },
    vertexShader: DOME_VERTEX,
    fragmentShader: DOME_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  return Object.assign(material, { dome });
}

// --- Shared assets ----------------------------------------------------------------------------------

interface SharedAssets {
  soil: BufferGeometry;
  body: BufferGeometry;
  leaflets: BufferGeometry;
  dome: BufferGeometry;
  tables: LeafletTables;
  eyes: CartoonEyes;
  materials: { soil: MeshToonMaterial; body: MeshToonMaterial };
}

let shared: SharedAssets | null = null;

function eyeCenters(): Vector3[] {
  const centers = [-1, 1].map((side) => {
    const az = FACE_AZ + side * EYE_DELTA;
    const p = headPoint(az, EYE_EL, new Vector3());
    const n = headNormal(az, EYE_EL, new Vector3());
    return p.addScaledVector(n, -EYE_R * 0.4).applyAxisAngle(new Vector3(0, 1, 0), FACE_AZ);
  });
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  centers.forEach((c) => c.set(x, y, c.z));
  return centers;
}

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = { soil: cartoon({ vertexColors: true, rim: 0.1 }), body: BODY_MATERIAL() };
  const eyes = new CartoonEyes({ centers: eyeCenters(), radius: EYE_R, faceAngle: EYE_FACE_ANGLE, lid: C.lid, lash: C.lash, iris: C.iris }, materials.body);
  const world = bindMatrices();
  const rng = new Random(707);
  const body = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  buildStem(body, rng);
  body.add(buildHead());
  const sclera = eyes.scleraGeometry.clone().applyMatrix4(new Matrix4().makeTranslation(0, HEAD_Y, 0).multiply(new Matrix4().makeRotationY(-FACE_AZ)));
  body.add(skin(sclera, () => B_HEAD));
  body.add(buildMouth());
  body.add(buildBrows());
  body.add(buildCheeks());
  buildFrondStalks(body, world, rng);
  buildPomPoms(body, world);
  const { geometry: leaflets, tables } = buildLeaflets(world);
  const dome = new SphereGeometry(1, 44, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.deleteAttribute("uv");
  shared = {
    soil: soilMoundGeometry({ seed: 31, radius: 0.32 }),
    body: body.build(),
    leaflets,
    dome,
    tables,
    eyes,
    materials,
  };
  return shared;
}

// --- Model ------------------------------------------------------------------------------------

/** Shy glances, in model space: the player, shyly down, the lane, away, its own leaves. */
const LOOKS: readonly Vector3[] = [
  new Vector3(0.15, 0.5, 1),
  new Vector3(0.45, -0.55, 1),
  new Vector3(1, 0.05, 0.05),
  new Vector3(-0.35, -0.3, 1),
  new Vector3(0.15, 0.5, 1),
  new Vector3(1, -0.5, -0.3),
];
/** Quick, nervous glances while it reopens. */
const NERVOUS: readonly Vector3[] = [new Vector3(1, 0.05, 0), new Vector3(0.2, 0.3, 1), new Vector3(1, -0.2, -0.4), new Vector3(0.6, 0.6, 0.6)];

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.9, happy: 0.45, focused: 0.7, surprised: 1, hurt: 0.06 };
/** Roughly where the eyes are in model space (for gazing at a threat). */
const EYES_AT = new Vector3(FACE_DIR.x * 0.15, HEAD_Y + 0.02, FACE_DIR.z * 0.15);
const Y_AXIS = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const HEAD_UNTILT_Q = new Quaternion().setFromAxisAngle(FACE_SIDE, -HEAD_TILT);
/** Straight ahead, in the eye frame, and how far the eyes may glance from it. */
const EYE_REST = new Vector3(Math.cos(EYE_FACE_ANGLE), Math.sin(EYE_FACE_ANGLE), 0);
const MAX_GLANCE = 0.5;
/** Straight ahead in model space (eyes shut tight while hiding). */
const FACE_LOOK = FACE_DIR.clone().multiplyScalar(Math.cos(HEAD_TILT + EYE_FACE_ANGLE)).setY(Math.sin(HEAD_TILT + EYE_FACE_ANGLE));
/** Mouth corners move along the face's "up" at the mouth. */
const MOUTH_UP = MOUTH[1]!.up.clone();
const _look = new Vector3();
const _q = new Quaternion();
const _qa = new Quaternion();
const _v = new Vector3();

interface FrondRig {
  def: FrondDef;
  rank: number;
  root: Bone;
  mid: Bone;
  bases: Bone[];
  mids: Bone[];
  rest: Quaternion;
  cover: Quaternion;
  phase: number;
  lean: number;
}

export class ShyMimosaModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly body: SkinnedMesh;
  private readonly leaflets: SkinnedMesh;
  private readonly dome: Mesh;
  private readonly skeleton: Skeleton;
  private readonly bones: Bone[];
  private readonly rigs: FrondRig[] = [];
  private readonly eyes: CartoonEyes;
  private readonly eyeFrame = new Group();
  private readonly leafMat: LeafletMaterial;
  private readonly depthMat: MeshDepthMaterial;
  private readonly domeMat: DomeMaterial;
  private readonly tables: LeafletTables;
  private own: MeshToonMaterial | null = null;
  // Per-frond fold state this frame: closing wave, reopening wave.
  private readonly close = new Float32Array(F);
  private readonly open = new Float32Array(F);
  // Little twitches (pokes, shivers, bites while not sheltered).
  private readonly twitchOn = new Uint8Array(F);
  private readonly twitchT = new Float32Array(F);
  private readonly twitchDepth = new Float32Array(F);
  private readonly shiver = new Float32Array(F);
  private readonly hurtPulse = new Float32Array(F);
  private nextShiver = 4 + Math.random() * 4;
  private nextLook = 1.5;
  private eyesAwake = true;
  private alertAmount = 0;
  private headYaw = 0;
  private headRoll = 0;
  private blush = 0;
  private hurtFlash = 0;
  private wasSheltering = false;
  private peekSide = 1;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.deathDuration = 1.8;
    const a = assets();
    this.root.name = "shy-mimosa";
    this.tables = a.tables;

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    const bones = buildRig();
    this.bones = bones;
    const rng = new Random(500 + (variant % 3) * 131);
    FRONDS.forEach((def, k) => {
      const root = bones[frondBone(k, 0)]!;
      this.rigs.push({
        def,
        rank: RANK[k]!,
        root,
        mid: bones[frondBone(k, 1)]!,
        bases: Array.from({ length: PINNAE }, (_, j) => bones[frondBone(k, 2 + 2 * j)]!),
        mids: Array.from({ length: PINNAE }, (_, j) => bones[frondBone(k, 3 + 2 * j)]!),
        rest: root.quaternion.clone(),
        cover: COVER[k]!,
        phase: rng.range(0, Math.PI * 2),
        lean: def.role === "hand" ? 0 : rng.range(-0.06, 0.06),
      });
    });

    this.body = new SkinnedMesh(a.body, a.materials.body);
    this.body.name = "body";
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.body.add(bones[B_STEM0]!);
    this.body.updateMatrixWorld(true);
    this.skeleton = new Skeleton(bones);
    this.body.bind(this.skeleton);

    const fold = foldUniforms();
    this.leafMat = leafletMaterial(fold);
    this.depthMat = leafletDepthMaterial(fold);
    this.leaflets = new SkinnedMesh(a.leaflets, this.leafMat);
    this.leaflets.name = "leaflets";
    this.leaflets.castShadow = true;
    this.leaflets.receiveShadow = true;
    this.leaflets.customDepthMaterial = this.depthMat;
    this.leaflets.bind(this.skeleton, this.body.bindMatrix);
    // Bones bend everything every frame; skip culling rather than track bounds.
    this.body.frustumCulled = false;
    this.leaflets.frustumCulled = false;

    this.domeMat = domeMaterial();
    this.dome = new Mesh(a.dome, this.domeMat);
    this.dome.name = "shield";
    this.dome.visible = false;
    this.dome.renderOrder = 3;
    this.dome.scale.set(DOME_R, DOME_H, DOME_R);

    this.eyes = CartoonEyes.from(a.eyes, a.materials.body);
    this.eyeFrame.name = "eyes";
    this.eyeFrame.rotation.y = -FACE_AZ;
    this.eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);
    // Slightly fuller lids (across the face only, so they stay centred on each eye): the irises stand
    // a touch proud of the eyeball and would show through a half-shut lid.
    this.eyes.lidPivot.children[0]!.scale.set(1.08, 1.08, 1);
    bones[B_HEAD]!.add(this.eyeFrame);

    this.content.add(this.soil, this.body, this.leaflets, this.dome);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  /** Average openness of the leaflets still on the plant (1 all open, 0 all folded shut). */
  get leafletOpenness(): number {
    const t = this.tables;
    const shedLevel = this.leafMat.fold.uShed.value;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < t.close.length; i++) {
      if (shedLevel >= t.shed[i]! + 0.06) continue;
      const k = t.frond[i]!;
      sum += 1 - foldOf(t.close[i]!, t.open[i]!, this.close[k]!, this.open[k]!);
      count++;
    }
    return count > 0 ? sum / count : 0;
  }

  /** Fraction of leaflets still attached (they drop off as the plant is eaten). */
  get leafletsLeft(): number {
    const shedLevel = this.leafMat.fold.uShed.value;
    let left = 0;
    for (const s of this.tables.shed) if (shedLevel < s + 0.06) left++;
    return left / this.tables.shed.length;
  }

  get leafletCount(): number {
    return this.tables.shed.length;
  }

  override get isAnimating(): boolean {
    if (super.isAnimating) return true;
    for (let k = 0; k < F; k++) if (this.twitchOn[k]) return true;
    return false;
  }

  override playPlanting(): void {
    super.playPlanting();
    // Still asleep in the seed: eyes shut until the leaves are out.
    this.eyesAwake = false;
    this.eyes.autoBlink = false;
    this.eyes.baseOpenness = 0;
    this.eyes.settle();
  }

  lookAt(direction: Vector3): void {
    // Model space → head (undo its yaw and tilt) → the eye frame.
    _look.copy(direction).applyAxisAngle(Y_AXIS, -this.headYaw).applyQuaternion(HEAD_UNTILT_Q).applyAxisAngle(Y_AXIS, FACE_AZ).normalize();
    // Glances stay within reach: pupils slide, and too far a slide would poke through shut lids.
    const angle = _look.angleTo(EYE_REST);
    if (angle > MAX_GLANCE) _look.lerp(EYE_REST, 1 - MAX_GLANCE / angle).normalize();
    this.eyes.lookAt(_look);
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterial();
  }

  private twitch(k: number, depth: number, delay: number): void {
    // A twitch on top of one still folding keeps the deeper fold.
    const running = this.twitchOn[k] === 1 && this.twitchT[k]! > 0 && this.twitchT[k]! < 0.45;
    this.twitchDepth[k] = running ? Math.max(depth, this.twitchDepth[k]!) : depth;
    this.twitchOn[k] = 1;
    this.twitchT[k] = -delay;
  }

  protected override onPoke(): void {
    // A real Mimosa folds when touched: a quick little fold and reopen, and a bashful blush.
    this.blush = 1;
    this.eyes.blink();
    this.nextLook = 1.2;
    this.lookAt(LOOKS[1]!);
    if (this.wasSheltering) return; // already folded up tight
    for (let k = 0; k < F; k++) this.twitch(k, 0.55, 0.025 * this.rigs[k]!.rank);
  }

  protected override onAlert(): void {
    // Eep: a nervous double blink and a startled twitch of the nearest fronds.
    this.eyes.blink(true);
    this.blush = Math.max(this.blush, 0.5);
    this.rigs.forEach((rig, k) => {
      if (rig.rank < 3) this.twitch(k, 0.22, 0.04 * rig.rank);
    });
  }

  protected override onHurt(): void {
    this.ownMaterial();
    this.hurtFlash = 1;
    this.eyes.blink();
    this.rigs.forEach((rig, k) => {
      if (rig.rank > 3) return;
      // Folded up behind its shield already: the reopening leaflets snap back shut a little.
      this.hurtPulse[k] = 1;
      if (this.wasSheltering) return;
      this.twitch(k, 0.4, 0.03 * rig.rank);
    });
  }

  protected override onShelter(): void {
    this.ownMaterial();
    this.twitchOn.fill(0);
    this.blush = 1;
    this.peekSide = Math.random() < 0.5 ? -1 : 1;
    this.eyes.blink();
  }

  protected override onShieldHit(): void {
    // Bites land on the lane side at about mouth height, a little scattered.
    this.domeMat.dome.uHitDir.value.set(0.92, 0.32 + Math.random() * 0.22, (Math.random() - 0.5) * 0.5).normalize();
  }

  protected override onDie(): void {
    this.ownMaterial();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
    this.twitchOn.fill(0);
  }

  protected override onSettle(): void {
    this.eyes.settle();
    this.eyes.pupils.visible = this.eyes.currentOpenness > 0.12;
  }

  private ownMaterial(): void {
    if (this.own) return;
    const sharedMat = assets().materials.body;
    const own = BODY_MATERIAL();
    this.content.traverse((node) => {
      const mesh = node as Mesh;
      if (mesh.isMesh && mesh.material === sharedMat) mesh.material = own;
    });
    this.own = own;
  }

  /** Timers: twitches, shivers and pulses (only while time runs). */
  private tick(f: PlantFrame, idle: boolean): void {
    const dt = f.dt;
    for (let k = 0; k < F; k++) {
      if (this.twitchOn[k]) {
        this.twitchT[k]! += dt;
        if (this.twitchT[k]! > 0.45 + 0.6 + 0.7 * this.twitchDepth[k]!) this.twitchOn[k] = 0;
      }
      this.shiver[k] = Math.max(0, this.shiver[k]! - dt * 1.6);
      this.hurtPulse[k] = Math.max(0, this.hurtPulse[k]! - dt * 1.2);
    }
    this.blush = Math.max(0, this.blush - dt * 0.45);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 6);
    if (idle && f.motion > 0) {
      this.nextShiver -= dt;
      if (this.nextShiver <= 0) {
        // A small shiver runs through one frond, and a couple of its tip leaflets flinch shut.
        const k = Math.floor(Math.random() * F);
        this.shiver[k] = 1;
        if (Math.random() < 0.6) this.twitch(k, 0.14 + Math.random() * 0.1, 0);
        this.nextShiver = 4.5 + Math.random() * 6;
      }
    }
  }

  protected pose(f: PlantFrame): void {
    const dt = f.dt;
    const t = f.time;
    const m = f.motion;
    const d = f.death;
    const g = f.growTime;
    const growing = Number.isFinite(g);

    // Shelter timeline: shield up for S seconds, then a slow reopening over R.
    const s = f.shelter;
    const S = f.shieldTime;
    const R = Math.max(1e-3, f.recoverTime);
    const sheltering = s >= 0 && d === 0;
    const shielded = sheltering && s < S;
    const recover = sheltering && s >= S ? clamp01((s - S) / R) : 0;
    if (dt > 0) this.tick(f, !sheltering && !growing && d === 0 && !f.alert);
    if (this.wasSheltering && !sheltering && d === 0) {
      // Fully open again: a relieved little smile.
      this.setMood("happy", 1.2);
      this.eyes.blink();
    }
    this.wasSheltering = sheltering;

    // Defeat: a shocked flinch, every leaflet snaps shut, it droops and wilts into the soil.
    const shock = d > 0 ? 1 - window01(d, 0.06, 0.2) : 0;
    const collapse = easeInOutSine(window01(d, 0.1, 0.5));
    const sink = Math.pow(window01(d, 0.5, 0.5), 2);
    const shudder = d > 0 ? Math.sin(t * 50) * 0.04 * shock : 0;
    const wilt = Math.max(f.wilt, collapse * 0.85);

    // Planting: soil heaps up, the stalk sprouts with its leaves folded, the face pops up, then it opens shyly.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const stemT = growing ? easeOutBack(window01(g, 0.06, 0.42), 1.8) : 1;
    const headT = growing ? easeOutBack(window01(g, 0.2, 0.4), 2.2) : 1;
    const pomT = growing ? easeOutBack(window01(g, 0.85, 0.4), 2.4) : 1;
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));

    const awake = (!growing || g > 1.05) && d < 0.5;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && d === 0;
      if (awake) {
        this.eyes.blink();
        this.lookAt(LOOKS[1]!);
        this.nextLook = 0.7;
      }
    }

    // Alert: eases in and out; a nervous tremble and a peek from behind its hands.
    this.alertAmount = dt > 0 ? damp(this.alertAmount, f.alert ? 1 : 0, 4, dt) : f.alert ? 1 : 0;
    // Hiding: snaps in when it shelters, eases back as it recovers.
    let hide = 0;
    if (sheltering) hide = s < S ? easeOutCubic(window01(s, 0.02, 0.28)) : 1 - easeInOutSine(window01(recover, 0.06, 0.82));
    const alert = this.alertAmount * (1 - collapse) * (1 - hide);
    const hit = f.shieldHit;
    const cover = Math.min(1, Math.max(hide, 0.2 * alert) + 0.1 * hit);
    // A quick peek out between its fingers halfway through the shield.
    const peek = shielded ? Math.sin(Math.PI * window01(s, S * 0.5, 0.55)) : 0;
    const flinch = Math.max(-0.5, f.flinch);

    // --- Leaflet fold, per frond -----------------------------------------------------------------
    const fold = this.leafMat.fold;
    for (let k = 0; k < F; k++) {
      const rig = this.rigs[k]!;
      const rank = rig.rank;
      let close = 0;
      let open = 0;
      let droop = 0;
      if (d > 0) {
        close = window01(d, 0.02 + 0.012 * rank, 0.2);
        droop = easeInOutSine(window01(d, 0.06, 0.45));
      } else if (sheltering) {
        // The cascade: frond by frond, each running tip → base, pinna by pinna.
        close = window01(s, 0.025 * rank, CLOSE_SECONDS);
        if (s >= S) {
          // Nervously, pair by pair: each frond in turn, with little hesitations.
          const start = 0.03 + 0.035 * rank;
          const p = clamp01((recover - start) / 0.66);
          const hesitant = p + 0.045 * Math.sin(p * Math.PI * 5 + rank * 1.7) * Math.sin(Math.PI * p);
          open = clamp01(hesitant * 1.03);
          open = Math.max(0, open - 0.3 * this.hurtPulse[k]!);
          droop = 1 - smoothstep(0, 0.75, open);
        } else {
          droop = easeOutCubic(window01(s, 0.05 + 0.025 * rank, 0.32));
        }
      } else if (growing) {
        close = 1;
        open = window01(g, 0.95 + 0.035 * rank, 0.5);
        droop = 0;
      } else if (this.twitchOn[k] && this.twitchT[k]! >= 0) {
        const tt = this.twitchT[k]!;
        const depth = this.twitchDepth[k]!;
        close = depth * smoothstep(0, 0.16, tt);
        open = window01(tt, 0.45, 0.6 + 0.7 * depth);
        droop = depth * 0.45 * smoothstep(0, 0.16, tt) * (1 - smoothstep(0, 0.8, open));
      }
      this.close[k] = close;
      this.open[k] = open;
      const folded = clamp01(close) * (1 - clamp01(open));
      const quiver = 0.04 * m + 0.35 * alert + (shielded ? 0.45 : sheltering ? 0.4 * (1 - recover) : 0) + 0.6 * this.shiver[k]! + 0.7 * hit + 0.5 * this.hurtPulse[k]!;
      fold.uFrond.value[k]!.set(close, open, quiver * (1 - collapse), 0.5 * wilt + 0.3 * collapse);

      // --- Frond bones -----------------------------------------------------------------------------
      const def = rig.def;
      const ph = rig.phase;
      const breeze = Math.sin(t * 1.1 + ph) * m;
      const sprout = growing && !sheltering ? easeOutBack(window01(g, 0.26 + 0.03 * rank, 0.42), 1.6) : 1;
      // Fresh sprouts hold their petioles up; they spread as the leaflets open.
      const tuck = growing && !sheltering ? 1 - easeOutCubic(window01(g, 0.6 + 0.03 * rank, 0.9)) : 0;
      const maxDroop = def.role === "back" ? 0.9 : def.role === "hand" ? 0.7 : 0.6;
      const lift = tuck * 0.7 - droop * maxDroop - 0.35 * wilt + 0.04 * breeze + rig.lean + flinch * 0.06 - 0.06 * alert * Math.sin(t * 37 + ph) * 0.3;
      _q.copy(rig.rest).multiply(_qa.setFromAxisAngle(X_AXIS, lift));
      _q.multiply(_qa.setFromAxisAngle(Z_AXIS, Math.sin(t * 0.83 + ph * 1.7) * 0.04 * m + f.wobble * 0.1 + shudder));
      let bend = -(0.12 + 0.25 * droop + 0.25 * wilt) + 0.03 * breeze;
      let pitchAdd = -0.3 * droop - 0.25 * wilt;
      let fanK = 1 - 0.7 * folded;
      if (def.role === "hand" && cover > 0) {
        // Hands up: swing in front of the face, petioles curling up, the pinnae screening it like fingers.
        const k2 = easeInOutSine(cover);
        _q.slerp(rig.cover, k2);
        bend += (COVER_BEND + 0.25 * droop) * k2;
        pitchAdd = pitchAdd * (1 - k2) + COVER_PITCH * k2;
        fanK = fanK * (1 - k2) + (COVER_FAN + 0.5 * peek + 0.35 * smoothstep(0.35, 0.8, recover)) * k2;
      }
      rig.root.quaternion.copy(_q);
      rig.root.scale.setScalar(Math.max(1e-3, sprout * (1 - 0.3 * collapse)));
      rig.mid.rotation.set(bend, 0, 0);
      for (let j = 0; j < PINNAE; j++) {
        const wave = Math.sin(t * 1.4 + ph + j * 0.9) * 0.03 * m;
        rig.bases[j]!.rotation.set(def.pitch + pitchAdd + wave, 0, FAN[j]! * def.fan * fanK, "ZXY");
        rig.mids[j]!.rotation.set(-(0.1 + 0.35 * wilt + 0.2 * droop) + wave * 0.6, 0, 0);
      }
    }
    fold.uLeafTime.value = t;
    fold.uShed.value = f.wilt;
    this.leafMat.color.copy(WHITE).lerp(WILT_TINT, wilt * 0.55);

    // --- Stem, neck and head ---------------------------------------------------------------------
    const bones = this.bones;
    const stem0 = bones[B_STEM0]!;
    const stem1 = bones[B_STEM1]!;
    const neck = bones[B_NECK]!;
    const head = bones[B_HEAD]!;
    stem0.scale.setScalar(Math.max(1e-3, stemT));
    const tremble = Math.sin(t * 41) * (0.012 * alert + (shielded ? 0.01 : 0) + 0.02 * hit);
    // Leans: X towards the lane (+X), Z towards the player (+Z). It shrinks away from danger.
    const leanX = Math.sin(t * 0.7) * 0.02 * m - 0.07 * alert - 0.12 * hide - 0.18 * hit - 0.16 * flinch + tremble + shudder + (FACE_DIR.x * 0.2) * wilt;
    const leanZ = Math.sin(t * 0.9 + 1) * 0.025 * m + f.wobble * 0.12 + FACE_DIR.z * (0.2 * wilt + 0.25 * collapse);
    stem1.rotation.set(leanZ * 0.4, 0, -leanX * 0.4);
    neck.rotation.set(leanZ * 0.6, 0, -leanX * 0.6);
    neck.scale.setScalar(Math.max(1e-3, headT * (1 - 0.3 * collapse)));

    // Head: shy tilts with its glances, ducks into its shoulders and bows when hiding.
    const threat = this.threat;
    const yawTarget = threat && d === 0 ? Math.max(-0.2, Math.min(0.3, 0.3 * (FACE_AZ - Math.atan2(threat.z - EYES_AT.z, threat.x - EYES_AT.x)))) : 0;
    this.headYaw = dt > 0 ? damp(this.headYaw, alert > 0.01 ? yawTarget * alert : 0, 5, dt) : alert > 0.5 ? yawTarget : 0;
    const rollTarget = (f.mood === "happy" ? 0.12 : 0.06) * this.peekSide * (1 - hide) + 0.1 * alert * this.peekSide;
    this.headRoll = dt > 0 ? damp(this.headRoll, rollTarget * Math.max(m, alert), 2.5, dt) : 0;
    const bow = 0.28 * hide + 0.08 * alert + 0.25 * wilt + 0.4 * collapse + 0.12 * hit - 0.12 * peek;
    head.quaternion.setFromAxisAngle(Y_AXIS, this.headYaw + Math.sin(t * 0.5) * 0.04 * m);
    head.quaternion.multiply(_qa.setFromAxisAngle(FACE_SIDE, HEAD_TILT - bow));
    head.quaternion.multiply(_qa.setFromAxisAngle(FACE_DIR, this.headRoll));
    const duck = 0.04 * hide + 0.015 * alert + 0.02 * hit;
    head.position.set(0, HEAD_Y - NECK_Y - duck, 0);
    const breath = Math.sin(t * (2.1 - 0.6 * f.wilt)) * m * (1 - 0.5 * f.wilt);
    const sq = f.squash * 0.08 + 0.05 * flinch + 0.05 * hit + 0.03 * hide;
    const shrivel = 1 - 0.1 * f.wilt;
    head.scale.set(shrivel * (1 + 0.014 * breath + sq * 0.7), shrivel * (1 - 0.012 * breath - sq), shrivel * (1 + 0.014 * breath + sq * 0.7));

    // Brows: shyly raised in the middle; worried when alert or recovering, scrunched while hiding.
    const squeeze = shielded ? 1 - peek : 0;
    const worried = Math.max(alert, sheltering ? 1 - recover : 0, f.mood === "hurt" ? 1 : 0, shock);
    for (let k = 0; k < 2; k++) {
      const rest = BROWS[k]!;
      const side = k === 0 ? -1 : 1;
      const bone = bones[B_BROW[k]!]!;
      const raise = 0.003 + 0.005 * worried - 0.01 * squeeze + (f.mood === "happy" ? 0.004 : 0) + 0.008 * shock - 0.004 * f.wilt;
      const tilt = side * (0.22 + 0.3 * worried + 0.1 * f.wilt);
      bone.position.copy(rest.pos).addScaledVector(rest.up, raise);
      bone.quaternion.setFromAxisAngle(rest.normal, tilt);
    }

    // Mouth: a sweet small smile; an "o" of surprise, a worried wobble when hiding, a frown when wilting.
    let smile = f.mood === "happy" ? 1.3 : f.mood === "hurt" ? -1 : 1;
    let open = f.mood === "happy" ? 1.1 : f.mood === "surprised" ? 1.7 : f.mood === "hurt" ? 1.0 : 0.85;
    let narrow = f.mood === "surprised" ? 0.6 : 0;
    smile -= 0.9 * alert + 1.6 * hide * (1 - recover * 0.5) + 1.3 * f.wilt;
    open = open * (1 - 0.5 * alert) * (1 - 0.45 * hide) + 0.4 * shock;
    narrow = Math.max(narrow, 0.45 * hide, 0.3 * alert);
    if (sheltering) smile += Math.sin(t * 13) * 0.25 * (1 - recover);
    const mouthOpen = Math.max(0.25, open);
    for (let k = 0; k < 3; k++) {
      const rest = MOUTH[k]!;
      const bone = bones[B_MOUTH[k]!]!;
      if (k === 1) {
        bone.position.copy(rest.pos).addScaledVector(MOUTH_UP, 0.003 * (smile - 1));
        bone.scale.set(1, mouthOpen, 1);
      } else {
        // Corners: up for a smile, down for a frown, drawn in for an "o".
        bone.position.copy(rest.pos).addScaledVector(MOUTH_UP, 0.008 * (smile - 1));
        bone.position.addScaledVector(_v.copy(MOUTH[1]!.pos).sub(rest.pos), 0.35 * narrow);
      }
    }

    // Cheeks: blushing harder when poked, startled or hiding; paling as it wilts.
    const blushK = (1 + 0.45 * this.blush + 0.25 * hide + 0.12 * alert + (growing && g > 1.0 ? 0.3 : 0)) * (1 - 0.45 * f.wilt) * (1 - collapse);
    bones[B_CHEEK[0]]!.scale.setScalar(Math.max(1e-3, blushK));
    bones[B_CHEEK[1]]!.scale.setScalar(Math.max(1e-3, blushK));

    // Pom-poms: the bun bobs on its head; the tall one nods. Both wilt and droop as it is eaten.
    const crown = bones[B_CROWN]!;
    crown.scale.setScalar(Math.max(1e-3, pomT * (1 - 0.28 * wilt) * (1 + 0.025 * Math.sin(t * 2.3) * m)));
    crown.rotation.set(Math.sin(t * 1.3) * 0.06 * m + 0.4 * wilt + f.wobble * 0.15, 0, Math.sin(t * 1.1) * 0.06 * m - 0.3 * wilt);
    const nod = Math.sin(t * 0.95 + 0.5) * 0.06 * m;
    bones[B_PED[0]]!.rotation.set(Math.sin(t * 0.7) * 0.03 * m - 0.15 * wilt, 0, 0.12 * wilt + 0.25 * collapse + f.wobble * 0.08 - 0.1 * hide);
    bones[B_PED[1]]!.rotation.set(nod + 0.35 * wilt + 0.3 * hide, 0, Math.sin(t * 1.15) * 0.05 * m + 0.3 * wilt);
    bones[B_PED[0]]!.scale.setScalar(Math.max(1e-3, growing ? easeOutBack(window01(g, 0.7, 0.5), 1.5) : 1 - 0.3 * collapse));
    bones[B_PED[2]]!.scale.setScalar(Math.max(1e-3, (growing ? pomT : 1) * (1 - 0.3 * wilt)));

    // Sinking away at the end of the defeat animation.
    this.content.position.y = -0.45 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.55 * sink));

    // --- The shield and the burst of light -------------------------------------------------------
    const dome = this.domeMat.dome;
    if (shielded) {
      const bloom = easeOutBack(window01(s, 0, 0.36), 1.5);
      const popStart = Math.max(0, S - 0.22);
      const pop = window01(s, popStart, S - popStart);
      // It flickers a little just before it pops.
      const warn = s > S - 0.8 ? 0.82 + 0.18 * Math.cos((s - (S - 0.8)) * 26) : 1;
      const k = Math.max(1e-3, bloom * (1 + 0.07 * pop));
      this.dome.scale.set(DOME_R * k, DOME_H * k * (1 + 0.02 * Math.sin(t * 3.1)), DOME_R * k);
      dome.uAlpha.value = clamp01(s / 0.1) * (1 - pop * pop) * warn;
      dome.uFlash.value = Math.exp(-s * 6) + 0.8 * pop;
    }
    this.dome.visible = shielded;
    dome.uTime.value = t;
    dome.uHit.value = hit;
    dome.uHitAge.value = 1 - hit;
    const flash = (sheltering && s < 0.6 ? Math.exp(-s * 7) : 0) + 0.25 * hit;

    // Colour: fades towards dry tan as it wilts, flashes pink-white from within when it shelters, pales when bitten.
    if (this.own) {
      this.own.color.copy(WHITE).lerp(WILT_TINT, wilt * 0.8);
      const bite = this.hurtFlash * this.hurtFlash * 0.3;
      this.own.emissive.copy(WILT_GLOW).multiplyScalar(wilt * 1.4).add(_flash.setRGB(bite, bite * 0.85, bite * 0.8)).add(_c1.copy(FLASH).multiplyScalar(flash * 0.75));
    }
    this.leafMat.emissive.copy(FLASH).multiplyScalar(flash * 0.6);

    // --- Eyes -----------------------------------------------------------------------------------
    const tired = 1 - 0.45 * f.wilt;
    const deathLids = d > 0 ? (1 - collapse) * (1 + shock * 0.3) : 1;
    let openness = MOOD_OPENNESS[f.mood] * (f.mood === "surprised" ? 1 : tired);
    if (alert > 0.3 && f.mood !== "hurt") openness = Math.max(openness * 0.85, 0.55);
    if (sheltering) {
      if (shielded) openness = s < 0.12 ? 1 : 0.32 * peek;
      else openness = (0.2 + 0.55 * smoothstep(0.05, 0.85, recover)) * tired;
    }
    if (growing && g < GROW_SECONDS + 0.3 && !sheltering) openness = Math.min(openness, 0.3 + 0.4 * window01(g, 1.2, 0.5));
    this.eyes.baseOpenness = awake ? Math.min(1, openness * deathLids) : 0;
    if (awake && d === 0 && shielded) {
      // Squeezed shut, then a peek out at the lane between its fingers.
      this.lookAt(peek > 0.2 ? NERVOUS[0]! : FACE_LOOK);
    } else if (awake && threat && d === 0 && !sheltering) {
      this.lookAt(_look.copy(threat).sub(EYES_AT));
      this.nextLook = 0.8;
    } else if (awake && d === 0 && dt > 0 && (m > 0 || sheltering)) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        if (sheltering) {
          // Darting, nervous glances while it dares to come out again.
          this.lookAt(NERVOUS[Math.floor(Math.random() * NERVOUS.length)]!);
          this.nextLook = 0.35 + Math.random() * 0.6;
        } else {
          const look = LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
          this.lookAt(_look.copy(look).add(_v.set(0, -0.7 * f.wilt, 0)));
          this.nextLook = 1.8 + Math.random() * 3;
          this.peekSide = look.x > 0.5 ? 1 : -1;
          // Caught looking at the player: a bashful smile.
          if (look === LOOKS[0] && f.mood === "idle" && Math.random() < 0.5) {
            this.setMood("happy", 1);
            this.blush = Math.max(this.blush, 0.6);
          }
        }
      }
    }
    this.eyes.update(dt, Math.max(m, threat || sheltering ? 1 : 0));
    // Squeezed shut: hide the pupils so nothing peeks through the lids.
    this.eyes.pupils.visible = this.eyes.currentOpenness > 0.12;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.leafMat.dispose();
    this.depthMat.dispose();
    this.domeMat.dispose();
    this.own?.dispose();
  }
}

/** Model-space bounds for picking (the shrub and its head, and the flowers above it). */
const HIT_VOLUMES = [new Box3(new Vector3(-0.5, 0, -0.5), new Vector3(0.52, 0.78, 0.52)), new Box3(new Vector3(-0.32, 0.7, -0.36), new Vector3(0.12, 1.06, 0.08))];

export const SHY_MIMOSA: PlantSpecies = {
  id: "shy-mimosa",
  name: "Shy Mimosa",
  blurb: "A bashful sensitive plant: bite it and it folds up behind a shimmering shield, and the shockwave shoves zombies back.",
  createModel: () => new ShyMimosaModel(),
  fieldScale: 1.4,
  combat: {
    maxHealth: 260,
    front: 0.68,
    shield: { duration: 3, recharge: 14, push: 2.4, reach: 2.6, rows: 1, stun: 0.8 },
  },
  seed: { cost: 100, cooldown: 18 },
  hitVolumes: HIT_VOLUMES,
  portrait: {
    camera: new Vector3(1.2, 1.02, 1.95),
    target: new Vector3(0.03, 0.5, 0.04),
    fov: 32,
  },
};
