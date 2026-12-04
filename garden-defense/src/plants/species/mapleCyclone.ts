import {
  AdditiveBlending,
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DataTexture,
  Euler,
  Group,
  LatheGeometry,
  LinearFilter,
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
  Vector2,
  Vector3,
} from "three";
import { samaraPairGeometry } from "../../combat/looks/samara.ts";
import { blobGeometry } from "../../geometry/organic.ts";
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
 * MAPLE CYCLONE: a young maple sapling (Acer) character.
 *
 * A stout little trunk with furrowed bark and a knobbly root flare grips its
 * soil mound. The bark smooths into a friendly face: big green eyes, a knot
 * of a nose, bushy brows and a wide, buck-toothed sporty grin under a red
 * sweatband. Twiggy arms end in maple-leaf hands (palm up, five fingers),
 * and a crown of crisp, lobed and serrated maple leaves, veined and pleated,
 * warms from rich green to orange and scarlet at the tips. Clusters of
 * winged keys (samaras) hang under the crown and twirl now and then.
 *
 * Personality: a cheerful, sporty show-off. It bounces on its toes when a
 * zombie comes, squares up with a determined grit, winds its whole crown back
 * like a discus thrower with a samara pair glinting on its palm, then whips
 * round and lets fly. When the samara comes home it snatches it out of the
 * air, twirls it on its fingertips and grins. Poke it and it pirouettes like
 * a little cyclone and gets dizzy.
 *
 * Damage is never shown as numbers: leaves brown, curl and tear, then drop
 * and drift down to lie round its feet; the crown thins to bare twigs; the
 * samaras spin away; bark nicks show pale wood; it droops and its eyes tire.
 * Defeat: a last flurry of leaves, then it topples over backwards and sinks
 * into the soil.
 *
 * Draw calls: soil, body (one skinned mesh: trunk, face, arms, twigs, crown
 * core, samaras, nicks), leaves (skinned to the same skeleton, with their own
 * shader for veins, drying, tearing and curling), pupils and lids; plus a
 * glint sprite while a samara is in hand.
 */

const C = {
  barkDeep: 0x4b2c1b,
  bark: 0x86583a,
  barkPlate: 0x9b6a45,
  barkLight: 0xb88758,
  face: 0xcf9d6c,
  faceLight: 0xe2b788,
  cheek: 0xf28a74,
  moss: 0x77a23e,
  rootDark: 0x5a3822,
  twig: 0x8b3c28,
  twigLight: 0xb35a3a,
  petiole: 0xc33a2c,
  leaf: 0x46a03a,
  leafDeep: 0x2e7c32,
  leafLight: 0x8ccb4c,
  leafGold: 0xeab83c,
  leafOrange: 0xf37a24,
  leafScarlet: 0xd42d26,
  leafRim: 0x6e2418,
  core: 0x1c4a22,
  coreTop: 0x2f6a2a,
  mouth: 0x3b120f,
  mouthDeep: 0x220708,
  tongue: 0xec6a72,
  tongueDeep: 0xc8434f,
  teeth: 0xfffaf0,
  teethShade: 0xe4dccb,
  lip: 0x4a2216,
  nose: 0xa8603c,
  noseTop: 0xd99263,
  brow: 0x3b2112,
  browLight: 0x6a3d22,
  lid: 0xbd8758,
  lash: 0x2d190d,
  iris: 0x3d9a3e,
  band: 0xe0352c,
  bandDeep: 0xa8231f,
  bandStripe: 0xfff1d4,
  wood: 0xf4dca6,
  woodRing: 0xd9a465,
  nickRim: 0x3a1f10,
} as const;

/** How the bark dulls as it is eaten: a grey-tan multiplies in, with a faint warm lift. */
const WILT_TINT = new Color(0xc9b8a0);
const WILT_GLOW = new Color(0x1c1206);
const WHITE = new Color(0xffffff);
const _flash = new Color();

// --- Layout (model space: faces +X, the camera sits towards +Z and above) -------------

/** Azimuth (from +X towards +Z) the face looks along: down the lane and towards the player. */
const FACE_AZ = 0.98;
const TRUNK_TOP = 0.98;
const EYE_Y = 0.54;
const EYE_DELTA = 0.52;
const EYE_R = 0.084;
/** Upward tilt of the open eyes (radians), so they read from the high game camera. */
const EYE_FACE_ANGLE = 0.22;
const NOSE_Y = 0.448;
const MOUTH_Y = 0.408;
const MOUTH_HALF = 0.5;
const MOUTH_DEPTH = 0.068;
/** The teeth end here (fraction down the mouth); below, the jaw opens and closes. */
const JAW_V = 0.3;
const BROW_Y = 0.638;
const BAND_Y = 0.698;
const ARM_Y = 0.43;
/** Shoulder azimuths: the throwing arm on the camera side, the other towards the lane's far side. */
const ARM_AZ = [FACE_AZ + 1.5, FACE_AZ - 1.8] as const;
const UPPER_ARM = 0.19;
const FOREARM = 0.16;
const HAND_PETIOLE = 0.024;
const HAND_SIZE = 0.155;
const CROWN_C = new Vector3(-0.06, 1.13, -0.05);
const CROWN_BONE_Y = 0.86;
const T_JOINTS = [0.24, 0.66, CROWN_BONE_Y] as const;
const GROW_SECONDS = 1.6;
const Y_AXIS = new Vector3(0, 1, 0);

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// --- Bones ----------------------------------------------------------------------------

const B_T0 = 0;
const B_T1 = 1;
const B_T2 = 2;
const B_CROWN = 3;
const B_CORE = 4;
const B_BROW = [5, 6] as const;
const B_MOUTH = 7;
const B_JAW = 8;
const B_TAIL = 9;
const B_ARM = [
  [10, 11, 12],
  [13, 14, 15],
] as const;
const B_HELD = 16;
const B_NICK = 17;

/** Bark nicks, revealed one by one as it is eaten: azimuth, height, size, the wilt that shows it. */
const NICKS = [
  { az: FACE_AZ + 0.2, y: 0.13, size: 1, at: 0.16, bone: B_T0 },
  { az: FACE_AZ + 1.2, y: 0.36, size: 0.9, at: 0.36, bone: B_T1 },
  { az: FACE_AZ + 1.95, y: 0.14, size: 0.95, at: 0.55, bone: B_T0 },
  { az: FACE_AZ + 1.05, y: 0.79, size: 0.75, at: 0.74, bone: B_T2 },
] as const;
const B_CLUSTER = B_NICK + NICKS.length;

/** Samara clusters hanging under the crown: direction from its heart, and the wilt at which each falls. */
const CLUSTERS = [
  { az: 2.35, el: -0.5, order: 0.34 },
  { az: 0.05, el: -0.55, order: 0.52 },
  { az: 3.7, el: -0.42, order: 0.7 },
] as const;
const B_LEAF = B_CLUSTER + CLUSTERS.length;

interface CrownLeaf {
  az: number;
  el: number;
  size: number;
  warmth: number;
  /** Damage at which it drops (it browns, curls and tears on the way there). */
  order: number;
  /** Rest transform in model space: petiole base and orientation. */
  at: Vector3;
  q: Quaternion;
  /** Where it ends up lying when it has fallen (model space). */
  ground: { at: Vector3; q: Quaternion };
  phase: number;
}

/** Height of the soil mound (and the lawn round it) at a distance from the stem. */
function groundHeight(r: number): number {
  const k = Math.max(0, 1 - (r / 0.42) ** 2);
  return r < 0.42 ? 0.03 + 0.095 * Math.sqrt(k) : 0.0;
}

/** A transform lying on the ground at angle φ, distance ρ, pointing (X) along azimuth `yaw`, tipped with the mound's slope. */
function groundPose(phi: number, rho: number, yaw: number, lift: number, extraTilt = 0): { at: Vector3; q: Quaternion } {
  const at = new Vector3(Math.cos(phi) * rho, groundHeight(rho) + lift, Math.sin(phi) * rho);
  const slope = rho < 0.42 ? Math.atan(0.095 * (rho / 0.42 ** 2) / Math.max(0.15, Math.sqrt(Math.max(0, 1 - (rho / 0.42) ** 2)))) : 0;
  const x = new Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  // Tip the leaf down the mound: rotate about the horizontal axis across the radial direction.
  const radial = new Vector3(Math.cos(phi), 0, Math.sin(phi));
  const across = new Vector3().crossVectors(Y_AXIS, radial).normalize();
  const tilt = new Quaternion().setFromAxisAngle(across, -Math.min(0.5, slope * 0.7) - extraTilt);
  const yawQ = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, Y_AXIS, new Vector3().crossVectors(x, Y_AXIS)));
  return { at, q: tilt.multiply(yawQ) };
}

const CROWN_LEAVES: readonly CrownLeaf[] = (() => {
  const rng = new Random(2718);
  // A shingled dome: a tuft on top, then rings of leaves pointing further and
  // further down the sides, each facing out and up (so both the low seed-card
  // camera and the steep game camera see their faces, not their edges).
  const rings = [
    { el: 1.5, n: 5, size: 0.24, point: 0.22, offset: 0.5 },
    { el: 0.95, n: 8, size: 0.26, point: -0.3, offset: 0.1 },
    { el: 0.4, n: 9, size: 0.275, point: -0.76, offset: 0.42 },
    { el: -0.14, n: 7, size: 0.25, point: -1.08, offset: 0.05 },
  ];
  const list: Omit<CrownLeaf, "order" | "ground">[] = [];
  for (const ring of rings) {
    for (let k = 0; k < ring.n; k++) {
      const az = ring.offset + (k / ring.n) * Math.PI * 2 + rng.range(-0.16, 0.16);
      const el = ring.el + rng.range(-0.07, 0.07);
      const out = new Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
      const at = CROWN_C.clone().addScaledVector(out, ring.el > 1.2 ? 0.15 : 0.17);
      const e = ring.point + rng.range(-0.1, 0.1);
      const x = new Vector3(Math.cos(e) * Math.cos(az), Math.sin(e), Math.cos(e) * Math.sin(az));
      // The face: square to the leaf, in the vertical plane through it, pointing up and out; rolled a little.
      const n = new Vector3(Math.cos(e + Math.PI / 2) * Math.cos(az), Math.sin(e + Math.PI / 2), Math.cos(e + Math.PI / 2) * Math.sin(az));
      const y = n.applyAxisAngle(x, rng.range(-0.28, 0.28));
      const z = new Vector3().crossVectors(x, y);
      const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
      const warmth = clamp01(0.55 + 0.4 * ((el + 0.12) / 1.54) + rng.range(-0.15, 0.15));
      list.push({ az, el, size: ring.size * rng.range(0.93, 1.07), warmth, at, q, phase: rng.range(0, Math.PI * 2) });
    }
  }
  // Drop order: shuffled, spread evenly from the first bite to the last.
  const ranks = list.map((_, i) => ({ i, key: rng.next() })).sort((a, b) => a.key - b.key);
  const orders = new Array<number>(list.length);
  ranks.forEach((r, k) => (orders[r.i] = 0.22 + (0.7 * k) / (list.length - 1)));
  // Fallen leaves land round its feet, mostly on the side the player sees.
  const spots = list.map((_, k) => -0.8 + (4.1 * (k + 0.5)) / list.length).sort(() => 0);
  const shuffled = spots.map((phi) => ({ phi, key: rng.next() })).sort((a, b) => a.key - b.key);
  return list.map((leaf, i) => {
    const phi = shuffled[i]!.phi + rng.range(-0.12, 0.12);
    const rho = rng.range(0.3, 0.38);
    return { ...leaf, order: orders[i]!, ground: groundPose(phi, rho, phi + rng.range(-0.7, 0.7), 0.012) };
  });
})();

const CLUSTER_GROUND = CLUSTERS.map((_, k) => groundPose(0.4 + k * 1.05, 0.3 + 0.03 * k, 1.2 + k * 2.1, 0.02, Math.PI / 2));

const BONE_COUNT = B_LEAF + CROWN_LEAVES.length;
const leafBone = (i: number) => B_LEAF + i;

// --- Small geometry helpers -------------------------------------------------------------

/** Up-axis aligned to `dir`, positioned at `at`. */
function orient(dir: Vector3, at: Vector3, scale = new Vector3(1, 1, 1)): Matrix4 {
  const q = new Quaternion().setFromUnitVectors(Y_AXIS, dir.clone().normalize());
  return new Matrix4().compose(at, q, scale);
}

const _c1 = new Color();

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

type Weights = [number, number, number, number];
const _w: Weights = [0, 1, 0, 0];

/** Adds skinIndex/skinWeight: per vertex two bones and the second one's weight, or one rigid bone. */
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
      index[i * 4] = w[0];
      index[i * 4 + 1] = w[2];
      weight[i * 4] = 1 - w[3];
      weight[i * 4 + 1] = w[3];
    }
  }
  g.setAttribute("skinIndex", new BufferAttribute(index, 4));
  g.setAttribute("skinWeight", new BufferAttribute(weight, 4));
  return g;
}

/** Trunk skinning by height: rigid between joints, blended across each one. */
function trunkWeights(y: number): Weights {
  const bones = [B_T0, B_T1, B_T2, B_CROWN];
  const h = [0.06, 0.06, 0.04];
  let k = 0;
  for (; k < T_JOINTS.length; k++) {
    const s = smoothstep(T_JOINTS[k]! - h[k]!, T_JOINTS[k]! + h[k]!, y);
    if (s < 1) {
      _w[0] = bones[k]!;
      _w[2] = bones[k + 1]!;
      _w[3] = s;
      return _w;
    }
  }
  _w[0] = _w[2] = bones[k]!;
  _w[3] = 0;
  return _w;
}

/** A tube with a tapering radius along a list of points. */
function taperedTube(points: readonly Vector3[], radius: (t: number) => number, segments: number, radial: number, color: (t: number, a: number, out: Color) => void): BufferGeometry {
  const curve = new CatmullRomCurve3([...points], false, "centripetal");
  const rows = segments + 1;
  const positions = new Float32Array(rows * radial * 3);
  const colors = new Float32Array(rows * radial * 3);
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
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const k = (i * radial + j) * 3;
      positions[k] = p.x + (normal.x * Math.cos(a) + binormal.x * Math.sin(a)) * r;
      positions[k + 1] = p.y + (normal.y * Math.cos(a) + binormal.y * Math.sin(a)) * r;
      positions[k + 2] = p.z + (normal.z * Math.cos(a) + binormal.z * Math.sin(a)) * r;
      color(t, a, c);
      colors.set([c.r, c.g, c.b], k);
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
  return g;
}

/** Flips a geometry's triangles if its normal near `probe` points against `outward`. */
function faceOutwards(g: BufferGeometry, probe: number, outward: Vector3): void {
  g.computeVertexNormals();
  const n = new Vector3().fromBufferAttribute(g.attributes.normal!, probe);
  if (n.dot(outward) >= 0) return;
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const t = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, t);
  }
  g.computeVertexNormals();
}

// --- Trunk surface ---------------------------------------------------------------------

/** The bole's radius by height: a sturdy, slightly pot-bellied trunk with a root flare, tapering into the crown. */
function trunkRadius(y: number): number {
  const belly = 0.024 * Math.sin(Math.PI * clamp01(y / 0.75));
  const neck = 0.078 * smoothstep(0.56, 0.95, y) + 0.03 * smoothstep(0.9, 1.0, y);
  const flare = 0.1 * Math.pow(1 - smoothstep(0, 0.17, y), 2);
  return 0.168 + belly - neck + flare;
}

/** The face pushes out a little (muzzle, cheeks, brow ridge) so it reads from above. */
function faceBulge(az: number, y: number): number {
  const d = angleDiff(az, FACE_AZ);
  const muzzle = 0.02 * Math.exp(-((d / 0.55) ** 2) - ((y - 0.4) / 0.08) ** 2);
  let cheeks = 0;
  for (const side of [-1, 1]) cheeks += 0.012 * Math.exp(-(((d - side * 0.56) / 0.2) ** 2) - ((y - 0.43) / 0.055) ** 2);
  const brow = 0.008 * Math.exp(-((d / 0.85) ** 2) - ((y - 0.635) / 0.035) ** 2);
  return muzzle + cheeks + brow;
}

/** How much of the smooth, pale face plate covers this spot (1 in the middle of the face). */
function faceMask(az: number, y: number): number {
  const d = angleDiff(az, FACE_AZ);
  return 1 - smoothstep(0.7, 1, Math.hypot(d / 1.05, (y - 0.49) / 0.19));
}

/** Bark relief (≤ 0): vertical plates split by furrows, with the odd horizontal crack. */
function barkRelief(az: number, y: number): { depth: number; plate: number } {
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  const u = (az / (Math.PI * 2)) * 12 + 0.9 * (valueNoise3(ca * 2, y * 3.2, sa * 2, 11) - 0.5) + 0.3 * Math.sin(y * 7 + az * 2);
  const plate = Math.abs(Math.sin(Math.PI * u));
  const crack = smoothstep(0.72, 0.92, valueNoise3(ca * 6, y * 15, sa * 6, 5));
  const furrow = 1 - smoothstep(0.06, 0.5, plate);
  const depth = -0.012 * furrow - 0.006 * crack * (1 - furrow);
  return { depth, plate: plate * (1 - crack) };
}

/** Root buttresses spreading into the soil. */
function rootLobes(az: number, y: number): number {
  return 0.06 * Math.pow(Math.max(0, Math.cos(5 * (az - 0.35))), 3) * (1 - smoothstep(0, 0.2, y));
}

/** A point on the smooth trunk surface (no bark furrows): the face and its features sit on this. */
function trunkPoint(az: number, y: number, out: Vector3): Vector3 {
  const r = trunkRadius(y) + faceBulge(az, y) + rootLobes(az, y);
  return out.set(Math.cos(az) * r, y, Math.sin(az) * r);
}

const _ta = new Vector3();
const _tb = new Vector3();

function trunkNormal(az: number, y: number, out: Vector3): Vector3 {
  const e = 1e-3;
  trunkPoint(az + e, y, _ta).sub(trunkPoint(az - e, y, _tb));
  const dAz = _ta.clone();
  trunkPoint(az, y + e, _ta).sub(trunkPoint(az, y - e, _tb));
  return out.crossVectors(_ta, dAz).normalize();
}

/** A surface frame on the trunk: X along increasing azimuth, Y up the surface, Z out of it. */
function trunkFrame(az: number, y: number, lift: number): Matrix4 {
  const p = trunkPoint(az, y, new Vector3());
  const n = trunkNormal(az, y, new Vector3());
  const x = new Vector3(-Math.sin(az), 0, Math.cos(az));
  const up = new Vector3().crossVectors(n, x).normalize();
  const tx = new Vector3().crossVectors(up, n).normalize();
  return new Matrix4().makeBasis(tx, up, n).setPosition(p.addScaledVector(n, lift));
}

function trunkColor(az: number, y: number, bark: { depth: number; plate: number }, out: Color): Color {
  const d = angleDiff(az, FACE_AZ);
  const ca = Math.cos(az);
  const sa = Math.sin(az);
  const furrow = clamp01(-bark.depth / 0.012);
  out.set(C.barkPlate).lerp(_c1.set(C.bark), 0.4 + 0.3 * valueNoise3(ca * 3, y * 6, sa * 3, 2));
  out.lerp(_c1.set(C.barkLight), smoothstep(0.75, 1, bark.plate) * 0.35 * valueNoise3(ca * 5, y * 11, sa * 5, 8));
  out.lerp(_c1.set(C.barkDeep), furrow * 0.85);
  // Darker, damp roots; a cushion of moss on the shady back.
  out.lerp(_c1.set(C.rootDark), (1 - smoothstep(0.02, 0.16, y)) * 0.55);
  const moss = smoothstep(0.55, 0.8, valueNoise3(ca * 3.5, y * 7, sa * 3.5, 21)) * (1 - smoothstep(0.08, 0.3, y)) * smoothstep(0.2, 0.9, -Math.cos(d));
  out.lerp(_c1.set(C.moss), moss * 0.8);
  // The face: a smooth, pale plate, lighter round the muzzle, with rosy cheeks.
  const face = faceMask(az, y);
  out.lerp(_c1.set(C.face), face * 0.92);
  out.lerp(_c1.set(C.faceLight), face * Math.exp(-((d / 0.5) ** 2) - ((y - 0.41) / 0.07) ** 2) * 0.6);
  for (const side of [-1, 1]) {
    const cheek = Math.exp(-(((d - side * 0.57) / 0.15) ** 2) - ((y - 0.425) / 0.04) ** 2);
    out.lerp(_c1.set(C.cheek), cheek * 0.65);
  }
  out.offsetHSL(0, 0, (valueNoise3(ca * 9, y * 18, sa * 9, 4) - 0.5) * 0.05);
  return out;
}

function buildTrunk(): BufferGeometry {
  const nAz = 44;
  const rows = 34;
  const y0 = -0.04;
  const positions: number[] = [];
  const colors: number[] = [];
  const c = new Color();
  const p = new Vector3();
  for (let i = 0; i <= rows; i++) {
    const y = y0 + ((TRUNK_TOP - y0) * i) / rows;
    for (let j = 0; j < nAz; j++) {
      const az = (j / nAz) * Math.PI * 2;
      const bark = barkRelief(az, y);
      const face = faceMask(az, y);
      trunkPoint(az, y, p);
      const r = Math.hypot(p.x, p.z) + bark.depth * (1 - face);
      positions.push(Math.cos(az) * r, y, Math.sin(az) * r);
      trunkColor(az, y, { depth: bark.depth * (1 - face), plate: bark.plate }, c);
      colors.push(c.r, c.g, c.b);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < nAz; j++) {
      const a = i * nAz + j;
      const b = i * nAz + ((j + 1) % nAz);
      index.push(a, a + nAz, b, b, a + nAz, b + nAz);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  faceOutwards(g, Math.floor(rows / 2) * nAz, new Vector3(1, 0, 0));
  return skin(g, (_, q) => trunkWeights(q.y));
}

// --- Face ------------------------------------------------------------------------------

/** Mouth rows (0 top lip → 1 bottom lip): teeth, then the dark mouth, then the tongue. */
const MOUTH_ROWS = [0, 0.12, 0.25, 0.3, 0.48, 0.64, 0.7, 0.85, 1] as const;
const MOUTH_COLS = 22;

/** Where (az, y) a point of the grin lies: u across (−1..1), v down (0 top lip, 1 bottom lip). */
function mouthAt(u: number, v: number): { az: number; y: number } {
  const top = MOUTH_Y + 0.02 * u * u;
  const depth = MOUTH_DEPTH * Math.pow(Math.max(0, 1 - u * u), 0.75) + 0.005;
  return { az: FACE_AZ + u * MOUTH_HALF * (1 - 0.06 * v), y: top - depth * v };
}

const MOUTH_FRAME = trunkFrame(FACE_AZ, MOUTH_Y, 0.004);
const JAW_AT = (() => {
  const m = mouthAt(0, JAW_V);
  return trunkPoint(m.az, m.y, new Vector3()).addScaledVector(trunkNormal(m.az, m.y, new Vector3()), 0.004);
})();

function buildMouth(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  const rows = MOUTH_ROWS.length;
  const positions: number[] = [];
  const colors: number[] = [];
  const jaw: boolean[] = [];
  const c = new Color();
  const p = new Vector3();
  const n = new Vector3();
  for (let j = 0; j <= MOUTH_COLS; j++) {
    const u = -1 + (2 * j) / MOUTH_COLS;
    for (let i = 0; i < rows; i++) {
      const v = MOUTH_ROWS[i]!;
      const { az, y } = mouthAt(u, v);
      trunkPoint(az, y, p).addScaledVector(trunkNormal(az, y, n), 0.004);
      positions.push(p.x, p.y, p.z);
      // Buck-toothed grin: a row of top teeth (two big front ones), a dark mouth and a tongue.
      const au = Math.abs(u);
      c.set(C.mouth).lerp(_c1.set(C.mouthDeep), (1 - au) * smoothstep(0.3, 0.6, v) * 0.6);
      const tongue = smoothstep(0.62, 0.7, v) * (1 - smoothstep(0.42, 0.62, au));
      c.lerp(_c1.set(C.tongue), tongue).lerp(_c1.set(C.tongueDeep), tongue * (1 - smoothstep(0.75, 1, v)) * Math.exp(-((u / 0.08) ** 2)) * 0.6);
      const teeth = v <= 0.25 + (au < 0.3 ? 0.05 : 0) && au < 0.8 ? 1 : 0;
      if (teeth) {
        c.set(C.teeth);
        // Gaps between the teeth: a centre line, and the edges of the two big front teeth.
        const gap = Math.min(Math.abs(u), Math.abs(au - 0.3), Math.abs(au - 0.55));
        c.lerp(_c1.set(C.teethShade), (1 - smoothstep(0.02, 0.06, gap)) * 0.8 + v * 0.6);
      }
      c.lerp(_c1.set(C.lip), smoothstep(0.85, 1, au) * 0.7);
      colors.push(c.r, c.g, c.b);
      jaw.push(v > JAW_V - 0.01);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < MOUTH_COLS; j++) {
    for (let i = 0; i < rows - 1; i++) {
      const a = j * rows + i;
      const d = a + rows;
      index.push(a, a + 1, d, d, a + 1, d + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  faceOutwards(g, (MOUTH_COLS / 2) * rows + 3, trunkNormal(FACE_AZ, MOUTH_Y - 0.03, new Vector3()));
  b.add(skin(g, (i) => (jaw[i] ? B_JAW : B_MOUTH)));

  // An inked lip line all round the grin (top half on the mouth, bottom half on the jaw).
  const loop: { p: Vector3; n: Vector3; jaw: boolean }[] = [];
  const steps = 18;
  for (let k = 0; k <= steps; k++) {
    const u = -1 + (2 * k) / steps;
    const { az, y } = mouthAt(u, 0);
    loop.push({ p: trunkPoint(az, y, new Vector3()), n: trunkNormal(az, y, new Vector3()), jaw: false });
  }
  for (let k = steps - 1; k > 0; k--) {
    const u = -1 + (2 * k) / steps;
    const { az, y } = mouthAt(u, 1);
    loop.push({ p: trunkPoint(az, y, new Vector3()), n: trunkNormal(az, y, new Vector3()), jaw: true });
  }
  const radial = 5;
  const lp: number[] = [];
  const lj: boolean[] = [];
  const count = loop.length;
  for (let k = 0; k < count; k++) {
    const prev = loop[(k + count - 1) % count]!;
    const next = loop[(k + 1) % count]!;
    const here = loop[k]!;
    const tangent = next.p.clone().sub(prev.p).normalize();
    const side = new Vector3().crossVectors(tangent, here.n).normalize();
    const r = 0.0065 * (here.jaw ? 1.15 : 1);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const q = here.p.clone().addScaledVector(here.n, 0.004 + Math.cos(a) * r * 0.6).addScaledVector(side, Math.sin(a) * r);
      lp.push(q.x, q.y, q.z);
      lj.push(here.jaw);
    }
  }
  const li: number[] = [];
  for (let k = 0; k < count; k++) {
    for (let j = 0; j < radial; j++) {
      const a = k * radial + j;
      const b2 = k * radial + ((j + 1) % radial);
      const c2 = ((k + 1) % count) * radial + j;
      const d2 = ((k + 1) % count) * radial + ((j + 1) % radial);
      li.push(a, b2, c2, b2, d2, c2);
    }
  }
  const lip = new BufferGeometry();
  lip.setAttribute("position", new BufferAttribute(new Float32Array(lp), 3));
  lip.setIndex(li);
  lip.computeVertexNormals();
  b.add(
    skin(lip, (i) => (lj[i] ? B_JAW : B_MOUTH)),
    { color: C.lip },
  );
  return b.build();
}

interface BrowRest {
  pos: Vector3;
  q: Quaternion;
  normal: Vector3;
  up: Vector3;
}

/** Brow rest frames (model space), left (−) then right (+) as the face sees it. */
const BROW_RESTS: readonly BrowRest[] = [-1, 1].map((side) => {
  const az = FACE_AZ + side * (EYE_DELTA + 0.04);
  const m = trunkFrame(az, BROW_Y, 0.012);
  const pos = new Vector3().setFromMatrixPosition(m);
  const q = new Quaternion().setFromRotationMatrix(m);
  return { pos, q, normal: new Vector3(0, 0, 1).applyQuaternion(q), up: new Vector3(0, 1, 0).applyQuaternion(q) };
});

function buildBrows(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  BROW_RESTS.forEach((rest, k) => {
    const brow = new SphereGeometry(1, 14, 8);
    brow.deleteAttribute("uv");
    brow.scale(0.064, 0.019, 0.017);
    // Arch the brow and taper its outer end.
    const pos = brow.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / 0.064;
      pos.setY(i, pos.getY(i) * (1 - 0.4 * Math.max(0, u * (k === 0 ? -1 : 1))) - 0.01 * u * u);
    }
    brow.computeVertexNormals();
    paint(brow, (q, out) => out.set(C.brow).lerp(_c1.set(C.browLight), smoothstep(-0.005, 0.02, q.y) * 0.45));
    brow.applyMatrix4(new Matrix4().compose(rest.pos, rest.q, new Vector3(1, 1, 1)));
    b.add(skin(brow, () => B_BROW[k]!));
  });
  return b.build();
}

function buildNose(): BufferGeometry {
  const nose = new SphereGeometry(1, 12, 9);
  nose.deleteAttribute("uv");
  nose.scale(0.026, 0.022, 0.022);
  paint(nose, (q, out) => out.set(C.nose).lerp(_c1.set(C.noseTop), smoothstep(-0.005, 0.02, q.y + q.z * 0.5) * 0.7));
  nose.applyMatrix4(trunkFrame(FACE_AZ, NOSE_Y, 0.01));
  return skin(nose, () => B_T1);
}

/** Eye centres in the eye frame (a child of the middle trunk bone, turned to face FACE_AZ). */
function eyeCenters(): Vector3[] {
  const centers = [-1, 1].map((side) => {
    const az = FACE_AZ + side * EYE_DELTA;
    const p = trunkPoint(az, EYE_Y, new Vector3());
    const n = trunkNormal(az, EYE_Y, new Vector3());
    return p.addScaledVector(n, -EYE_R * 0.42).sub(new Vector3(0, T_JOINTS[0], 0)).applyAxisAngle(Y_AXIS, FACE_AZ);
  });
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  centers.forEach((c) => c.set(x, y, c.z));
  return centers;
}

/** The sweatband: a puffy red band with cream stripes, knotted at the back with two fluttering tails. */
const KNOT_AZ = FACE_AZ + 2.05;
const KNOT_AT = (() => {
  const r = trunkRadius(BAND_Y) + 0.03;
  return new Vector3(Math.cos(KNOT_AZ) * r, BAND_Y, Math.sin(KNOT_AZ) * r);
})();

function buildBand(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  const profile: Vector2[] = [];
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / steps;
    const y = 0.031 * Math.sin(a);
    profile.push(new Vector2(trunkRadius(BAND_Y + y) - 0.003 + 0.017 * Math.cos(a), BAND_Y + y));
  }
  const band = new LatheGeometry(profile, 40);
  band.deleteAttribute("uv");
  paint(band, (p, out) => {
    const v = (p.y - BAND_Y) / 0.031;
    out.set(C.band).lerp(_c1.set(C.bandStripe), smoothstep(0.5, 0.62, Math.abs(v)) * (1 - smoothstep(0.82, 0.9, Math.abs(v))));
    out.lerp(_c1.set(C.bandDeep), smoothstep(0.88, 1, Math.abs(v)) * 0.6);
  });
  b.add(skin(band, (_, q) => trunkWeights(q.y)));
  // The knot.
  const knot = new SphereGeometry(1, 10, 8);
  knot.deleteAttribute("uv");
  knot.scale(0.03, 0.027, 0.022);
  paint(knot, (q, out) => out.set(C.band).lerp(_c1.set(C.bandDeep), smoothstep(0.0, -0.025, q.y) * 0.6));
  const radial = new Vector3(Math.cos(KNOT_AZ), 0, Math.sin(KNOT_AZ));
  knot.applyMatrix4(orient(radial, KNOT_AT.clone().addScaledVector(radial, -0.008)));
  b.add(skin(knot, () => B_T2));
  // Two tails trailing back and down from the knot.
  const along = new Vector3(-Math.sin(KNOT_AZ), 0, Math.cos(KNOT_AZ));
  for (const side of [-1, 1]) {
    const segments = 6;
    const positions: number[] = [];
    const colors: number[] = [];
    const ts: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const s = i / segments;
      const centre = KNOT_AT.clone()
        .addScaledVector(radial, 0.025 + 0.05 * s)
        .addScaledVector(Y_AXIS, -0.15 * s + 0.01 * Math.sin(s * 5 + side))
        .addScaledVector(along, side * (0.012 + 0.045 * s));
      const width = 0.034 - 0.008 * s;
      const notch = i === segments ? 0.025 : 0;
      for (const e of [-1, 1]) {
        const q = centre.clone().addScaledVector(along, e * width * 0.5).addScaledVector(Y_AXIS, notch * (e === side ? 1 : 0));
        positions.push(q.x, q.y, q.z);
        _c1.set(C.band).lerp(new Color(C.bandStripe), e > 0 ? 0.0 : 0.0).lerp(new Color(C.bandDeep), s * 0.3);
        colors.push(_c1.r, _c1.g, _c1.b);
        ts.push(s);
      }
    }
    const index: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const tail = new BufferGeometry();
    tail.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    tail.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
    tail.setIndex(index);
    tail.computeVertexNormals();
    b.add(
      skin(tail, (i) => {
        _w[0] = B_T2;
        _w[2] = B_TAIL;
        _w[3] = smoothstep(0, 0.35, ts[i]!);
        return _w;
      }),
    );
  }
  return b.build();
}

// --- Bark nicks ---------------------------------------------------------------------------

/** Where each nick's bone sits: just under the bark, so a hidden (scaled to 0) nick vanishes inside the trunk. */
const NICK_RESTS = NICKS.map((nick) => {
  const m = trunkFrame(nick.az, nick.y, -0.03);
  return { pos: new Vector3().setFromMatrixPosition(m) };
});

function buildNicks(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  NICKS.forEach((nick, k) => {
    const around = 18;
    const rings = [0, 0.45, 0.78, 0.9, 1];
    const positions: number[] = [];
    const colors: number[] = [];
    const p = new Vector3();
    const n = new Vector3();
    const r0 = trunkRadius(nick.y);
    for (let i = 0; i < rings.length; i++) {
      const rho = rings[i]!;
      for (let j = 0; j < (i === 0 ? 1 : around); j++) {
        const phi = (j / around) * Math.PI * 2;
        // A lens-shaped gouge with a scalloped, tooth-marked edge.
        const edge = 1 + 0.14 * Math.pow(Math.abs(Math.cos(phi * 3.5 + k)), 2);
        const du = Math.cos(phi) * rho * edge * 0.055 * nick.size;
        const dv = Math.sin(phi) * rho * edge * 0.03 * nick.size;
        const az = nick.az + du / r0;
        const y = nick.y + dv;
        trunkPoint(az, y, p).addScaledVector(trunkNormal(az, y, n), 0.003 - 0.004 * (1 - rho * rho));
        positions.push(p.x, p.y, p.z);
        _c1.set(C.wood).lerp(new Color(C.woodRing), smoothstep(0.35, 0.6, rho) * (1 - smoothstep(0.6, 0.8, rho)) * 0.8);
        _c1.lerp(new Color(C.nickRim), smoothstep(0.82, 0.95, rho));
        colors.push(_c1.r, _c1.g, _c1.b);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < around; j++) index.push(0, 1 + j, 1 + ((j + 1) % around));
    for (let i = 1; i < rings.length - 1; i++) {
      for (let j = 0; j < around; j++) {
        const a = 1 + (i - 1) * around + j;
        const bb = 1 + (i - 1) * around + ((j + 1) % around);
        index.push(a, a + around, bb, bb, a + around, bb + around);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
    g.setIndex(index);
    faceOutwards(g, 0, trunkNormal(nick.az, nick.y, new Vector3()));
    b.add(skin(g, () => B_NICK + k));
  });
  return b.build();
}

// --- Arms -------------------------------------------------------------------------------

interface ArmRest {
  shoulder: Vector3;
  q: Quaternion;
  radial: Vector3;
}

/** The arms' bind pose: straight out from the shoulder (local X), palm up (local Y). */
const ARM_RESTS: readonly ArmRest[] = ARM_AZ.map((az) => {
  const radial = new Vector3(Math.cos(az), 0, Math.sin(az));
  const shoulder = trunkPoint(az, ARM_Y, new Vector3()).addScaledVector(radial, -0.02);
  const z = new Vector3().crossVectors(radial, Y_AXIS);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(radial, Y_AXIS, z));
  return { shoulder, q, radial };
});

function buildArms(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  ARM_RESTS.forEach((rest, side) => {
    const bones = B_ARM[side]!;
    const length = UPPER_ARM + FOREARM + 0.015;
    const points = [0, 0.3, 0.55, 0.8, 1].map((t) => rest.shoulder.clone().addScaledVector(rest.radial, t * length).add(new Vector3(0, 0.008 * Math.sin(Math.PI * t), 0)));
    const tube = taperedTube(
      points,
      (t) => 0.043 * (1 - t) + 0.021 * t + 0.007 * Math.exp(-(((t - UPPER_ARM / length) / 0.05) ** 2)),
      14,
      7,
      (t, a, out) => out.set(C.twig).lerp(_c1.set(C.twigLight), smoothstep(0.4, 0.95, Math.cos(a * 3 + t * 9)) * 0.35 + (1 - t) * 0.1),
    );
    b.add(
      skin(tube, (_, p) => {
        const s = p.clone().sub(rest.shoulder).dot(rest.radial);
        const e = smoothstep(UPPER_ARM - 0.03, UPPER_ARM + 0.03, s);
        const w = smoothstep(UPPER_ARM + FOREARM - 0.03, UPPER_ARM + FOREARM + 0.02, s);
        if (w > 0) {
          _w[0] = bones[1];
          _w[2] = bones[2];
          _w[3] = w;
        } else {
          _w[0] = bones[0];
          _w[2] = bones[1];
          _w[3] = e;
        }
        return _w;
      }),
    );
    // A knot where the branch grows from the trunk, and a bud at the elbow.
    const knot = new SphereGeometry(0.046, 10, 8);
    knot.deleteAttribute("uv");
    paint(knot, (q, out) => out.set(C.bark).lerp(_c1.set(C.barkLight), smoothstep(-0.02, 0.04, q.y) * 0.5));
    knot.translate(rest.shoulder.x, rest.shoulder.y, rest.shoulder.z);
    b.add(skin(knot, () => bones[0]));
    const bud = new SphereGeometry(0.016, 8, 6);
    bud.deleteAttribute("uv");
    bud.scale(1, 1.4, 1);
    const elbow = rest.shoulder.clone().addScaledVector(rest.radial, UPPER_ARM);
    bud.applyMatrix4(orient(new Vector3(0, 1, 0).addScaledVector(rest.radial, 0.5), elbow.add(new Vector3(0, 0.022, 0))));
    b.add(skin(bud, () => bones[1]), { color: C.petiole });
  });
  return b.build();
}

/** The wrist bones' bind matrices (model space). */
function wristMatrix(side: number): Matrix4 {
  const rest = ARM_RESTS[side]!;
  const at = rest.shoulder.clone().addScaledVector(rest.radial, UPPER_ARM + FOREARM);
  return new Matrix4().compose(at, rest.q, new Vector3(1, 1, 1));
}

/** Where the held samara sits on the throwing hand's palm (wrist space). */
const HELD_LOCAL = new Vector3(HAND_PETIOLE + HAND_SIZE * 0.42, 0.03, 0);

// --- Maple leaves --------------------------------------------------------------------------

interface OutlinePoint {
  x: number;
  z: number;
  /** 0 at a sinus → 1 at a lobe tip. */
  tip: number;
  /** Which lobe it belongs to. */
  lobe: number;
}

/** Five palmate lobes: angle from the main axis, length, and the big teeth along each side. */
const LOBES = [
  { angle: -2.14, length: 0.5, teeth: [0.15] },
  { angle: -1.1, length: 0.84, teeth: [0.16, 0.1] },
  { angle: 0, length: 1, teeth: [0.16, 0.1] },
  { angle: 1.1, length: 0.84, teeth: [0.16, 0.1] },
  { angle: 2.14, length: 0.5, teeth: [0.15] },
] as const;
/** Sinus depths between the lobes (the first and last are the petiole notch). */
const SINUSES = [0.12, 0.3, 0.42, 0.42, 0.3, 0.12] as const;
const TOOTH_AT: Record<number, readonly number[]> = { 1: [0.5], 2: [0.36, 0.66] };
/** Rings of the blade mesh (fractions of the way from the petiole junction to the margin). */
const LEAF_RINGS = [0.3, 0.66, 1] as const;

/** The maple outline, walked counter-clockwise from the petiole notch (unit leaf: main lobe length 1). */
function mapleOutline(rng: Random): OutlinePoint[] {
  const pts: OutlinePoint[] = [];
  const sinusAngle = (k: number) => (k === 0 ? -Math.PI : k === LOBES.length ? Math.PI : (LOBES[k - 1]!.angle + LOBES[k]!.angle) / 2);
  const polar = (a: number, r: number) => new Vector2(Math.cos(a) * r, Math.sin(a) * r);
  LOBES.forEach((lobe, k) => {
    const S0 = polar(sinusAngle(k), SINUSES[k]!);
    const S1 = polar(sinusAngle(k + 1), SINUSES[k + 1]!);
    const T = polar(lobe.angle + rng.range(-0.04, 0.04), lobe.length * rng.range(0.94, 1.05));
    if (k === 0) pts.push({ x: S0.x, z: S0.y, tip: 0, lobe: k });
    const teeth = TOOTH_AT[lobe.teeth.length]!;
    // One edge of the lobe: points at parameter s (0 sinus → 1 tip), bulging out a little, with teeth pointing tipwards.
    const edge = (from: Vector2, forward: boolean) => {
      const d = T.clone().sub(from);
      // Outward normal for the counter-clockwise walk.
      const walk = forward ? d.clone() : d.clone().negate();
      const n = new Vector2(walk.y, -walk.x).normalize();
      const at = (s: number, out: number) => from.clone().addScaledVector(d, s).addScaledVector(n, out + 0.035 * lobe.length * Math.sin(Math.PI * s));
      const list: OutlinePoint[] = [];
      teeth.forEach((s, j) => {
        const h = lobe.teeth[j]! * 0.5 * lobe.length * rng.range(0.85, 1.15);
        const valley = at(s - 0.08, -0.008);
        const tip = at(s + 0.05, h);
        list.push({ x: valley.x, z: valley.y, tip: s - 0.08, lobe: k }, { x: tip.x, z: tip.y, tip: s + 0.05, lobe: k });
      });
      return forward ? list : list.reverse();
    };
    pts.push(...edge(S0, true));
    pts.push({ x: T.x, z: T.y, tip: 1, lobe: k });
    pts.push(...edge(S1, false));
    if (k < LOBES.length - 1) pts.push({ x: S1.x, z: S1.y, tip: 0, lobe: k });
  });
  return pts;
}

/** Distance (unit leaf) from a point to the nearest main vein: the rays from the junction through each lobe tip. */
function veinDistance(x: number, z: number, tips: readonly Vector2[]): number {
  let best = Infinity;
  for (const t of tips) {
    const len = t.length();
    const along = (x * t.x + z * t.y) / len;
    const d = along <= 0 ? Math.hypot(x, z) : along >= len ? Math.hypot(x - t.x, z - t.y) : Math.abs(x * t.y - z * t.x) / len;
    best = Math.min(best, d);
  }
  return best;
}

interface LeafSpec {
  size: number;
  warmth: number;
  petiole: number;
  seed: number;
}

/**
 * A crisp maple leaf in its own frame: the petiole from the origin along +X to
 * the junction, then the palmate blade around it (main lobe along +X, face
 * up +Y). Carries the per-vertex data the leaf shader needs: `aF` (0 at the
 * junction → 1 at the margin, −1 on the petiole), `aTear` (low values tear
 * first) and `aVein` (distance to the nearest main vein, in leaf lengths).
 */
function mapleLeaf(spec: LeafSpec): BufferGeometry {
  const rng = new Random(spec.seed);
  const outline = mapleOutline(rng);
  const n = outline.length;
  const tips = LOBES.map((_, k) => {
    const p = outline.find((o) => o.lobe === k && o.tip === 1)!;
    return new Vector2(p.x, p.z);
  });
  const L = spec.size;
  const J = new Vector3(spec.petiole, 0.012, 0);
  const lobeTear = LOBES.map(() => rng.range(-0.2, 0.2));
  const positions: number[] = [];
  const colors: number[] = [];
  const fs: number[] = [];
  const tears: number[] = [];
  const veins: number[] = [];
  const c = new Color();
  const vertex = (x: number, z: number, f: number, tipness: number, lobe: number) => {
    const r = Math.hypot(x, z);
    const phi = Math.atan2(z, x);
    let delta = Infinity;
    for (const t of tips) delta = Math.min(delta, Math.abs(angleDiff(phi, Math.atan2(t.y, t.x))));
    const ridge = smoothstep(0, 0.42, delta);
    // A shallow bowl, pleated along the veins (valleys) with the lobe tips arching back down.
    const y = 0.1 * r * r + 0.05 * r * (ridge - 0.4) - 0.16 * Math.max(0, r - 0.55) ** 2 + 0.02 * r * (valueNoise3(x * 4, z * 4, spec.seed, 3) - 0.5);
    positions.push(J.x + x * L, J.y + y * L, J.z + z * L);
    // Colour: rich green, pale at the heart, warming to gold, orange and scarlet at the lobe tips.
    const heat = spec.warmth * smoothstep(0.24, 1, f) * (0.35 + 0.65 * tipness);
    c.set(C.leaf).lerp(_c1.set(C.leafDeep), 0.25 * ridge * f);
    c.lerp(_c1.set(C.leafLight), 0.5 * (1 - f) ** 2);
    c.lerp(_c1.set(C.leafGold), smoothstep(0.1, 0.36, heat) * 0.7);
    c.lerp(_c1.set(C.leafOrange), smoothstep(0.32, 0.66, heat));
    c.lerp(_c1.set(C.leafScarlet), smoothstep(0.5, 0.86, heat));
    if (f >= 1) c.lerp(_c1.set(C.leafRim), 0.22);
    c.offsetHSL(0, 0, (valueNoise3(x * 7, z * 7, spec.seed * 1.7, 9) - 0.5) * 0.07);
    colors.push(c.r, c.g, c.b);
    fs.push(f);
    // Tears start at the margins (some lobes first), with the odd hole nibbled further in.
    const base = 0.12 + 0.88 * (1 - f);
    tears.push(f === 0 ? 2 : base + lobeTear[lobe]! * f + rng.range(-0.2, 0.2) * f);
    veins.push(veinDistance(x, z, tips));
  };
  vertex(0, 0, 0, 0, 2);
  for (const f of LEAF_RINGS) for (const o of outline) vertex(o.x * f, o.z * f, f, o.tip, o.lobe);
  // A couple of nibbled holes inside the blade.
  for (let k = 0; k < 2; k++) tears[1 + n + rng.int(0, n - 1)] = 0.08;
  const index: number[] = [];
  for (let j = 0; j < n; j++) index.push(0, 1 + j, 1 + ((j + 1) % n));
  for (let ring = 0; ring < LEAF_RINGS.length - 1; ring++) {
    for (let j = 0; j < n; j++) {
      const a = 1 + ring * n + j;
      const b = 1 + ring * n + ((j + 1) % n);
      index.push(a, a + n, b, b, a + n, b + n);
    }
  }
  const blade = new BufferGeometry();
  blade.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  blade.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  blade.setAttribute("aF", new BufferAttribute(new Float32Array(fs), 1));
  blade.setAttribute("aTear", new BufferAttribute(new Float32Array(tears), 1));
  blade.setAttribute("aVein", new BufferAttribute(new Float32Array(veins), 1));
  blade.setIndex(index);
  faceOutwards(blade, 0, Y_AXIS);

  // The petiole: a slim red stalk.
  const stalk = taperedTube([new Vector3(0, 0, 0), new Vector3(spec.petiole * 0.5, 0.012, 0), J.clone().add(new Vector3(0.006, 0, 0))], (t) => 0.0075 - 0.002 * t, 3, 5, (t, _, out) =>
    out.set(C.petiole).lerp(_c1.set(C.twig), (1 - t) * 0.5),
  );
  const count = stalk.attributes.position!.count;
  stalk.setAttribute("aF", new BufferAttribute(new Float32Array(count).fill(-1), 1));
  stalk.setAttribute("aTear", new BufferAttribute(new Float32Array(count).fill(2), 1));
  stalk.setAttribute("aVein", new BufferAttribute(new Float32Array(count).fill(1), 1));
  const b = new PartBuilder({ keep: ["aF", "aTear", "aVein"] });
  b.add(blade);
  b.add(stalk);
  const g = b.build();
  g.userData.junction = J;
  return g;
}

/**
 * Places a leaf (built by `mapleLeaf`) in model space with `matrix` and adds
 * the attributes the leaf shader reads: where its blade starts and which way
 * it faces (so it can curl about its own heart), and (f, order, tear, vein).
 */
function placeLeaf(leaf: BufferGeometry, matrix: Matrix4, size: number, order: number, bone: number): BufferGeometry {
  const g = leaf.clone().applyMatrix4(matrix);
  const junction = (leaf.userData.junction as Vector3).clone().applyMatrix4(matrix);
  const axis = new Vector3(0, 1, 0).transformDirection(matrix);
  const count = g.attributes.position!.count;
  const root = new Float32Array(count * 4);
  const axes = new Float32Array(count * 3);
  const info = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    root.set([junction.x, junction.y, junction.z, size], i * 4);
    axes.set([axis.x, axis.y, axis.z], i * 3);
    info.set([g.attributes.aF!.getX(i), order, g.attributes.aTear!.getX(i), g.attributes.aVein!.getX(i)], i * 4);
  }
  g.setAttribute("aRoot", new BufferAttribute(root, 4));
  g.setAttribute("aAxis", new BufferAttribute(axes, 3));
  g.setAttribute("aInfo", new BufferAttribute(info, 4));
  return skin(g, () => bone);
}

// --- Crown, twigs and samaras -------------------------------------------------------------

function buildCrown(b: PartBuilder): void {
  // The crown's leafy heart: a dark, lumpy cushion of foliage (it shrinks away as the leaves fall).
  const core = blobGeometry({ detail: 2, seed: 5, roughness: 0.24, frequency: 2.3 }).clone();
  paint(core, (p, out) => {
    out.set(C.core).lerp(_c1.set(C.coreTop), smoothstep(-0.6, 0.9, p.y) * 0.8);
    out.offsetHSL(0, 0, (valueNoise3(p.x * 5, p.y * 5, p.z * 5, 3) - 0.5) * 0.08);
  });
  core.applyMatrix4(new Matrix4().compose(CROWN_C.clone().add(new Vector3(0, -0.02, 0)), new Quaternion(), new Vector3(0.22, 0.15, 0.22)));
  b.add(skin(core, () => B_CORE));
  // A twig out to every leaf: bare branches show once the leaves have gone.
  CROWN_LEAVES.forEach((leaf) => {
    const from = CROWN_C.clone().add(new Vector3(0, -0.04, 0));
    const mid = from.clone().lerp(leaf.at, 0.5).add(new Vector3(0, 0.025, 0));
    const twig = taperedTube([from, mid, leaf.at], (t) => 0.014 - 0.006 * t, 3, 4, (t, _, out) => out.set(C.twig).lerp(_c1.set(C.twigLight), t * 0.4));
    b.add(skin(twig, () => B_CROWN));
  });
  // The leader: the trunk's tip runs on up into the crown.
  const leader = taperedTube([new Vector3(0, TRUNK_TOP - 0.06, 0), CROWN_C.clone().add(new Vector3(0, 0.04, 0)), CROWN_C.clone().add(new Vector3(0.02, 0.2, 0.01))], (t) => 0.05 - 0.035 * t, 4, 6, (t, _, out) =>
    out.set(C.bark).lerp(_c1.set(C.twig), t),
  );
  b.add(skin(leader, () => B_CROWN));
}

/** Rest position (model space) of each samara cluster's bone: where its stalk hangs from the crown. */
const CLUSTER_AT = CLUSTERS.map((c) => CROWN_C.clone().add(new Vector3(Math.cos(c.el) * Math.cos(c.az), Math.sin(c.el), Math.cos(c.el) * Math.sin(c.az)).multiplyScalar(0.24)));

function buildClusters(b: PartBuilder): void {
  const pair = samaraPairGeometry("low");
  // Hanging: the pair's stalk (+Z) points up to its twig, the wings droop into a Λ.
  const hang = new Matrix4().makeRotationX(-Math.PI / 2);
  CLUSTERS.forEach((_, k) => {
    const at = CLUSTER_AT[k]!;
    const stalk = taperedTube([at.clone(), at.clone().add(new Vector3(0.01, -0.035, 0)), at.clone().add(new Vector3(0, -0.07, 0))], (t) => 0.008 - 0.002 * t, 3, 5, (_, __, out) => out.set(C.petiole));
    b.add(skin(stalk, () => B_CLUSTER + k));
    for (const [dx, dy, yaw, s] of [
      [0, -0.068, 0.3 + k, 0.44],
      [0.008, -0.055, 1.9 + k, 0.38],
    ] as const) {
      const m = new Matrix4()
        .makeTranslation(at.x + dx, at.y + dy, at.z)
        .multiply(new Matrix4().makeRotationY(yaw))
        .multiply(new Matrix4().makeScale(s, s, s))
        .multiply(hang)
        .multiply(new Matrix4().makeTranslation(0, 0, -0.05));
      b.add(skin(pair.clone().applyMatrix4(m), () => B_CLUSTER + k));
    }
  });
}

// --- The leaf material --------------------------------------------------------------------

const LEAF_VERTEX_HEADER = /* glsl */ `
attribute vec4 aRoot;
attribute vec3 aAxis;
attribute vec4 aInfo;
uniform float uWilt;
uniform float uGrow;
uniform float uTime;
uniform float uFlutter;
uniform vec2 uGrip;
varying float vBrown;
varying float vTear;
varying float vCut;
varying float vVein;
varying float vF;
varying float vTone;
`;

/**
 * Per-leaf life cycle, before skinning: each leaf (by its `order`) browns,
 * tears and curls up as damage approaches the point where it drops. Young
 * leaves start rolled up and unfurl when planted; hands cup to grip. The
 * curl bends every radial line of the blade into an arc about the leaf's own
 * heart, turning the normals with it, so it stays smooth and lit correctly.
 */
const LEAF_VERTEX_CURL = /* glsl */ `
float mlBlade = step(0.0, aInfo.x);
float mlF = max(aInfo.x, 0.0);
float mlOrder = aInfo.y;
float mlHand = step(1.5, mlOrder);
float mlSide = step(2.5, mlOrder);
float mlDamage = (1.0 - mlHand) * smoothstep(max(0.02, mlOrder - 0.3), mlOrder - 0.02, uWilt);
vBrown = max(mlDamage, mlHand * smoothstep(0.3, 1.0, uWilt) * 0.75);
vCut = (1.0 - mlHand) * smoothstep(max(0.04, mlOrder - 0.42), mlOrder - 0.04, uWilt) * 0.6 + mlHand * smoothstep(0.45, 1.0, uWilt) * 0.35;
vTear = aInfo.z;
vVein = aInfo.w;
vF = mlF;
vTone = fract(mlOrder * 7.31);
float mlStagger = fract(mlOrder * 3.7) * 0.35;
float mlOpen = smoothstep(mlStagger, mlStagger + 0.65, uGrow);
float mlCurl = (mix(uGrip.x, uGrip.y, mlSide) * mlHand + vBrown * 1.5 * (1.0 - mlHand) + (1.0 - mlOpen) * 3.3) * mlBlade;
vec3 mlRel = position - aRoot.xyz;
float mlUp = dot(mlRel, aAxis);
vec3 mlFlat = mlRel - aAxis * mlUp;
float mlR = length(mlFlat);
vec3 mlCurled = position;
float mlK = mlCurl / max(aRoot.w, 1e-3);
if (abs(mlK) > 1e-4 && mlR > 1e-5) {
  vec3 mlDir = mlFlat / mlR;
  float mlA = mlK * mlR;
  float mlCos = cos(mlA);
  float mlSin = sin(mlA);
  mlCurled = aRoot.xyz + mlDir * (mlSin / mlK) + aAxis * ((1.0 - mlCos) / mlK + mlUp);
  vec3 mlAx = normalize(cross(mlDir, aAxis));
  objectNormal = objectNormal * mlCos + cross(mlAx, objectNormal) * mlSin + mlAx * dot(mlAx, objectNormal) * (1.0 - mlCos);
}
mlCurled += aAxis * sin(uTime * 7.0 + mlOrder * 40.0 + mlF * 2.5) * uFlutter * mlF * mlF * aRoot.w * mlBlade;
`;

const LEAF_FRAGMENT_HEADER = /* glsl */ `
varying float vBrown;
varying float vTear;
varying float vCut;
varying float vVein;
varying float vF;
varying float vTone;
`;

/** Torn bits are cut away (their ragged edges scorched brown). */
const LEAF_FRAGMENT_TEAR = /* glsl */ `
if (vTear < vCut) discard;
`;

/** Crisp veins at any distance, and drying: a dull tan-brown that keeps the veins and darkens at the edges. */
const LEAF_FRAGMENT_COLOR = /* glsl */ `
{
  float mlW = mix(0.024, 0.007, vF);
  float mlAA = fwidth(vVein) * 1.1 + 1e-4;
  float mlVein = (1.0 - smoothstep(mlW - mlAA, mlW + mlAA, vVein)) * step(0.0001, vF + 0.001) * (1.0 - smoothstep(0.9, 1.0, vF));
  vec3 mlLight = diffuseColor.rgb * 1.22 + vec3(0.14, 0.12, 0.03);
  diffuseColor.rgb = mix(diffuseColor.rgb, mlLight, mlVein * 0.7);
  vec3 mlDry = mix(vec3(0.55, 0.35, 0.16), vec3(0.76, 0.54, 0.27), vTone) * diffuse;
  mlDry *= 1.0 - 0.32 * smoothstep(0.62, 1.0, vF);
  mlDry = mix(mlDry, mlDry * 1.3, mlVein);
  diffuseColor.rgb = mix(diffuseColor.rgb, mlDry, vBrown);
  float mlScorch = (1.0 - smoothstep(vCut, vCut + 0.07, vTear)) * step(0.01, vCut);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.17, 0.08) * diffuse, mlScorch * 0.85);
}
`;

interface LeafUniforms {
  uWilt: { value: number };
  uGrow: { value: number };
  uTime: { value: number };
  uFlutter: { value: number };
  uGrip: { value: Vector2 };
}

type LeafMaterial = MeshToonMaterial & { readonly leaf: LeafUniforms };

/** The leaves' material: one per plant, since every plant dries out on its own (the shader program is shared). */
function leafMaterial(): LeafMaterial {
  const material = cartoon({ vertexColors: true, rim: 0.22, doubleSided: true });
  const leaf: LeafUniforms = { uWilt: { value: 0 }, uGrow: { value: 1 }, uTime: { value: 0 }, uFlutter: { value: 0 }, uGrip: { value: new Vector2() } };
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    Object.assign(shader.uniforms, leaf);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${LEAF_VERTEX_HEADER}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${LEAF_VERTEX_CURL}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = mlCurled;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${LEAF_FRAGMENT_HEADER}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${LEAF_FRAGMENT_TEAR}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${LEAF_FRAGMENT_COLOR}`);
  };
  material.customProgramCacheKey = () => "cartoon-v1|none|maple-leaf-v1";
  return Object.assign(material, { leaf });
}

let glintTexture: DataTexture | null = null;

/** A four-pointed sparkle (white; tinted by the sprite). */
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
      const arms = Math.exp(-((ay / (0.08 * (1 - ax) + 0.008)) ** 2)) * Math.max(0, 1 - ax) ** 1.6 + Math.exp(-((ax / (0.08 * (1 - ay) + 0.008)) ** 2)) * Math.max(0, 1 - ay) ** 1.6;
      const core = Math.exp(-((d / 0.2) ** 2));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(Math.min(1, arms + core) * 255);
    }
  }
  glintTexture = new DataTexture(data, size, size, RGBAFormat);
  glintTexture.magFilter = LinearFilter;
  glintTexture.minFilter = LinearFilter;
  glintTexture.generateMipmaps = false;
  glintTexture.needsUpdate = true;
  return glintTexture;
}

// --- Skeleton spec and shared assets ---------------------------------------------------------

interface BoneSpec {
  parent: number;
  /** Rest position and orientation in model space. */
  at: Vector3;
  q: Quaternion;
  name: string;
}

const BONES: readonly BoneSpec[] = (() => {
  const specs: BoneSpec[] = new Array(BONE_COUNT);
  const id = new Quaternion();
  const set = (i: number, parent: number, at: Vector3, q: Quaternion, name: string) => (specs[i] = { parent, at, q, name });
  set(B_T0, -1, new Vector3(), id, "trunk");
  set(B_T1, B_T0, new Vector3(0, T_JOINTS[0], 0), id, "face");
  set(B_T2, B_T1, new Vector3(0, T_JOINTS[1], 0), id, "trunk-top");
  set(B_CROWN, B_T2, new Vector3(0, CROWN_BONE_Y, 0), id, "crown");
  set(B_CORE, B_CROWN, CROWN_C.clone(), id, "crown-core");
  BROW_RESTS.forEach((rest, k) => set(B_BROW[k]!, B_T1, rest.pos, rest.q, `brow-${k}`));
  const mouthQ = new Quaternion().setFromRotationMatrix(MOUTH_FRAME);
  set(B_MOUTH, B_T1, new Vector3().setFromMatrixPosition(MOUTH_FRAME), mouthQ, "mouth");
  set(B_JAW, B_MOUTH, JAW_AT.clone(), mouthQ, "jaw");
  set(B_TAIL, B_T2, KNOT_AT.clone(), id, "band-tails");
  ARM_RESTS.forEach((rest, side) => {
    const [s, e, w] = B_ARM[side]!;
    set(s, B_T1, rest.shoulder, rest.q, `shoulder-${side}`);
    set(e, s, rest.shoulder.clone().addScaledVector(rest.radial, UPPER_ARM), rest.q, `elbow-${side}`);
    set(w, e, rest.shoulder.clone().addScaledVector(rest.radial, UPPER_ARM + FOREARM), rest.q, `wrist-${side}`);
  });
  set(B_HELD, B_ARM[0][2], HELD_LOCAL.clone().applyMatrix4(wristMatrix(0)), ARM_RESTS[0]!.q, "held");
  NICKS.forEach((nick, k) => set(B_NICK + k, nick.bone, NICK_RESTS[k]!.pos, id, `nick-${k}`));
  CLUSTERS.forEach((_, k) => set(B_CLUSTER + k, B_CROWN, CLUSTER_AT[k]!, id, `samaras-${k}`));
  CROWN_LEAVES.forEach((leaf, i) => set(leafBone(i), B_CROWN, leaf.at, leaf.q, `leaf-${i}`));
  return specs;
})();

interface SharedAssets {
  soil: BufferGeometry;
  body: BufferGeometry;
  leaves: BufferGeometry;
  eyes: CartoonEyes;
  materials: { soil: MeshToonMaterial; body: MeshToonMaterial };
}

const MATERIALS = {
  body: () => cartoon({ vertexColors: true, rim: 0.3, doubleSided: true }),
  soil: () => cartoon({ vertexColors: true, rim: 0.1 }),
};

let shared: SharedAssets | null = null;

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = { soil: MATERIALS.soil(), body: MATERIALS.body() };
  const eyes = new CartoonEyes({ centers: eyeCenters(), radius: EYE_R, faceAngle: EYE_FACE_ANGLE, lid: C.lid, lash: C.lash, iris: C.iris }, materials.body);

  const body = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  body.add(buildTrunk());
  const sclera = eyes.scleraGeometry.clone().applyMatrix4(new Matrix4().makeTranslation(0, T_JOINTS[0], 0).multiply(new Matrix4().makeRotationY(-FACE_AZ)));
  body.add(skin(sclera, () => B_T1));
  body.add(buildMouth());
  body.add(buildBrows());
  body.add(buildNose());
  body.add(buildBand());
  body.add(buildArms());
  body.add(buildNicks());
  buildCrown(body);
  buildClusters(body);
  // The samara pair it throws, resting on the palm (hidden until it winds up).
  const held = samaraPairGeometry("full").applyMatrix4(new Matrix4().compose(BONES[B_HELD]!.at, BONES[B_HELD]!.q, new Vector3(0.6, 0.6, 0.6)).multiply(new Matrix4().makeRotationY(Math.PI / 2)));
  body.add(skin(held, () => B_HELD));

  const leaves = new PartBuilder({ keep: ["skinIndex", "skinWeight", "aRoot", "aAxis", "aInfo"] });
  CROWN_LEAVES.forEach((leaf, i) => {
    const g = mapleLeaf({ size: leaf.size, warmth: leaf.warmth, petiole: 0.05, seed: 100 + i * 13 });
    leaves.add(placeLeaf(g, new Matrix4().compose(leaf.at, leaf.q, new Vector3(1, 1, 1)), leaf.size, leaf.order, leafBone(i)));
  });
  // Hands: a maple leaf on each wrist, palm up, fingers out (order 2 and 3 mark them as hands).
  for (const side of [0, 1]) {
    const g = mapleLeaf({ size: HAND_SIZE, warmth: 0.55, petiole: HAND_PETIOLE, seed: 31 + side });
    leaves.add(placeLeaf(g, wristMatrix(side), HAND_SIZE, 2 + side, B_ARM[side]![2]));
  }

  shared = {
    soil: soilMoundGeometry({ seed: 61, radius: 0.42 }),
    body: body.build(),
    leaves: leaves.build(),
    eyes,
    materials,
  };
  return shared;
}

// --- Poses -------------------------------------------------------------------------------------

/** An arm's joint angles: swing (forwards, round the trunk), lift (up), the elbow's, the wrist's, and the hand's grip. */
interface ArmPose {
  swing: number;
  lift: number;
  elbowSwing: number;
  elbowLift: number;
  wrist: number;
  grip: number;
}

const pose = (swing: number, lift: number, elbowSwing: number, elbowLift: number, wrist: number, grip: number): ArmPose => ({ swing, lift, elbowSwing, elbowLift, wrist, grip });

/** [throwing arm, other arm] for each pose. */
const ARM_POSES = {
  rest: [pose(1.0, -0.85, 0.65, 0.95, -0.1, 0.15), pose(0.95, -0.9, 0.55, 0.9, -0.05, 0.1)],
  alert: [pose(0.85, -0.15, 1.05, 0.55, -0.25, 0.35), pose(1.2, -0.1, 0.75, 0.45, -0.2, 0.55)],
  cocked: [pose(0.3, 0.12, 0.05, 0.08, -0.15, 0.85), pose(0.55, 0.35, 0.2, 0.15, 0.0, -0.2)],
  release: [pose(1.61, -0.12, 0.0, 0.05, -0.1, -0.35), pose(-0.2, 0.1, 0.3, 0.2, 0.0, 0.2)],
  follow: [pose(1.95, -0.45, 0.7, 0.3, -0.1, -0.1), pose(-0.4, -0.2, 0.5, 0.4, 0.0, 0.2)],
  catch: [pose(1.85, 0.3, 0.2, 0.35, -0.2, 1.0), pose(1.3, 0.25, 0.6, 0.5, 0.0, 0.3)],
  show: [pose(1.05, 0.95, 0.45, 1.05, -0.9, 0.55), pose(1.25, 0.2, 0.6, 0.6, 0.0, 0.2)],
  flare: [pose(0.6, 0.6, 0.0, 0.1, 0.0, -0.2), pose(0.6, 0.6, 0.0, 0.1, 0.0, -0.2)],
};

function copyPose(out: ArmPose, a: ArmPose): ArmPose {
  out.swing = a.swing;
  out.lift = a.lift;
  out.elbowSwing = a.elbowSwing;
  out.elbowLift = a.elbowLift;
  out.wrist = a.wrist;
  out.grip = a.grip;
  return out;
}

function mixPose(out: ArmPose, b: ArmPose, k: number): ArmPose {
  if (k <= 0) return out;
  out.swing += (b.swing - out.swing) * k;
  out.lift += (b.lift - out.lift) * k;
  out.elbowSwing += (b.elbowSwing - out.elbowSwing) * k;
  out.elbowLift += (b.elbowLift - out.elbowLift) * k;
  out.wrist += (b.wrist - out.wrist) * k;
  out.grip += (b.grip - out.grip) * k;
  return out;
}

/** The twist of the whole upper body (radians; positive turns the face towards the lane, negative winds it back). */
const YAW = { alert: 0.3, cocked: -0.9, release: 1.2, follow: 1.45 } as const;
/** Fraction of the wind-up spent rearing back; the rest is the whip. */
const WIND = 0.62;

// --- Model ---------------------------------------------------------------------------------------

/** Glances, in model space: the player, the lane, a peek along the row, the sky. */
const LOOKS: readonly Vector3[] = [new Vector3(0.25, 0.5, 1), new Vector3(1, 0.05, 0.1), new Vector3(1, 0.05, 0.1), new Vector3(-0.2, 0.2, 1), new Vector3(0.6, 0.9, 0.4)];

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.8, happy: 0.4, focused: 0.5, surprised: 1, hurt: 0.08 };
/** Roughly where the eyes are in model space (for gazing at a threat). */
const EYE_REST = new Vector3(Math.cos(EYE_FACE_ANGLE), Math.sin(EYE_FACE_ANGLE), 0);
const EYES_AT = new Vector3(Math.cos(FACE_AZ) * 0.2, EYE_Y, Math.sin(FACE_AZ) * 0.2);
/** Topples over backwards, away from the lane and a little towards the player. */
const TOPPLE_AXIS = new Vector3().crossVectors(Y_AXIS, new Vector3(-1, 0, 0.35).normalize()).normalize();
const _look = new Vector3();
const _v = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _e = new Euler();

interface Drop {
  bone: Bone;
  parent: Bone;
  rest: { at: Vector3; q: Quaternion };
  order: number;
  ground: { at: Vector3; q: Quaternion };
  kind: "leaf" | "samaras";
  /** 0 on the plant, 1 falling, 2 lying on the ground. */
  state: 0 | 1 | 2;
  time: number;
  from: { at: Vector3; q: Quaternion };
  phase: number;
}

const LEAF_FALL = 1.35;
const SIDES = [0, 1] as const;
const SAMARA_FALL = 1.1;

export class MapleCycloneModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly body: SkinnedMesh;
  private readonly leaves: SkinnedMesh;
  private readonly skeleton: Skeleton;
  private readonly bones: Bone[];
  private readonly eyes: CartoonEyes;
  private readonly eyeFrame = new Group();
  private readonly leafMat: LeafMaterial;
  private readonly glint: Sprite;
  private readonly glintMat: SpriteMaterial;
  private readonly drops: Drop[] = [];
  private readonly arm: [ArmPose, ArmPose] = [copyPose({} as ArmPose, ARM_POSES.rest[0]!), copyPose({} as ArmPose, ARM_POSES.rest[1]!)];
  private readonly armTmp: ArmPose = copyPose({} as ArmPose, ARM_POSES.rest[0]!);
  private own: MeshToonMaterial | null = null;
  private nextLook = 1.5;
  private eyesAwake = true;
  private hurtFlash = 0;
  private alertAmount = 0;
  private upperYaw = 0;
  private sinceRelease = -1;
  private pokeTime = -1;
  private spin = { index: 0, time: -1 };
  private nextSpin = 3 + Math.random() * 4;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.attackWindup = 0.36;
    this.deathDuration = 1.8;
    const a = assets();
    this.root.name = "maple-cyclone";

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;
    this.soil.rotation.y = variant * 2.1;

    // The rig, from the spec (rest transforms relative to each parent).
    const bones: Bone[] = BONES.map((spec) => {
      const bone = new Bone();
      bone.name = spec.name;
      return bone;
    });
    const worldQ = BONES.map((s) => s.q);
    BONES.forEach((spec, i) => {
      const bone = bones[i]!;
      if (spec.parent < 0) {
        bone.position.copy(spec.at);
        bone.quaternion.copy(spec.q);
        return;
      }
      const parent = BONES[spec.parent]!;
      const inv = _q.copy(worldQ[spec.parent]!).invert();
      bone.position.copy(spec.at).sub(parent.at).applyQuaternion(inv);
      bone.quaternion.copy(inv).multiply(spec.q);
      bones[spec.parent]!.add(bone);
    });
    this.bones = bones;

    this.body = new SkinnedMesh(a.body, a.materials.body);
    this.body.name = "body";
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.body.add(bones[B_T0]!);
    this.body.updateMatrixWorld(true);
    this.skeleton = new Skeleton(bones);
    this.body.bind(this.skeleton);

    this.leafMat = leafMaterial();
    this.leaves = new SkinnedMesh(a.leaves, this.leafMat);
    this.leaves.name = "leaves";
    this.leaves.castShadow = true;
    this.leaves.receiveShadow = true;
    this.leaves.bind(this.skeleton, this.body.bindMatrix);
    // Bones bend, twist and drop things every frame; skip culling rather than track bounds.
    this.body.frustumCulled = false;
    this.leaves.frustumCulled = false;

    // Everything that can fall off: crown leaves and samara clusters.
    const local = (i: number) => ({ at: bones[i]!.position.clone(), q: bones[i]!.quaternion.clone() });
    CROWN_LEAVES.forEach((leaf, i) => {
      this.drops.push({ bone: bones[leafBone(i)]!, parent: bones[B_CROWN]!, rest: local(leafBone(i)), order: leaf.order, ground: leaf.ground, kind: "leaf", state: 0, time: 0, from: { at: new Vector3(), q: new Quaternion() }, phase: leaf.phase });
    });
    CLUSTERS.forEach((c, k) => {
      this.drops.push({ bone: bones[B_CLUSTER + k]!, parent: bones[B_CROWN]!, rest: local(B_CLUSTER + k), order: c.order, ground: CLUSTER_GROUND[k]!, kind: "samaras", state: 0, time: 0, from: { at: new Vector3(), q: new Quaternion() }, phase: k * 2.1 });
    });

    // The muzzle and the glint ride on the samara in the throwing hand.
    const held = bones[B_HELD]!;
    const muzzle = new Object3D();
    muzzle.name = "muzzle";
    this.muzzleMarker = muzzle;
    this.glintMat = new SpriteMaterial({ map: glintMap(), color: 0xfff0b0, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glint = new Sprite(this.glintMat);
    this.glint.name = "glint";
    this.glint.position.set(0.03, 0.06, 0.04);
    this.glint.renderOrder = 6;
    this.glint.visible = false;
    held.add(muzzle, this.glint);

    // Eyes: an eye frame on the face bone, turned to face FACE_AZ.
    this.eyes = CartoonEyes.from(a.eyes, a.materials.body);
    this.eyeFrame.name = "eyes";
    this.eyeFrame.rotation.y = -FACE_AZ;
    this.eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);
    // Slightly fuller lids (in their plane of rotation only), so a squint covers the top of the iris.
    this.eyes.lidPivot.scale.set(1.055, 1.055, 1);
    bones[B_T1]!.add(this.eyeFrame);

    this.content.add(this.soil, this.body, this.leaves);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  override playPlanting(): void {
    super.playPlanting();
    // Still a seedling in the soil: eyes shut until it has sprouted.
    this.eyesAwake = false;
    this.eyes.autoBlink = false;
    this.eyes.baseOpenness = 0;
    this.eyes.settle();
  }

  override get isAnimating(): boolean {
    if (super.isAnimating || this.pokeTime >= 0 || this.sinceRelease >= 0 || this.spin.time >= 0) return true;
    for (const drop of this.drops) if (drop.state === 1) return true;
    return false;
  }

  lookAt(direction: Vector3): void {
    // Model space → the face bone (undo its twist) → the eye frame.
    this.eyes.lookAt(_look.copy(direction).applyAxisAngle(Y_AXIS, -this.upperYaw).applyAxisAngle(Y_AXIS, FACE_AZ));
  }

  override getMuzzle(position: Vector3, direction: Vector3): boolean {
    if (!super.getMuzzle(position, direction)) return false;
    // The hand whirls round, but the samara always heads off down the lane.
    direction.set(1, 0, 0).transformDirection(this.root.matrixWorld);
    return true;
  }

  /** Fraction of the crown's leaves still on the tree (1 healthy, 0 bare). */
  get foliage(): number {
    let on = 0;
    let all = 0;
    for (const drop of this.drops) {
      if (drop.kind !== "leaf") continue;
      all++;
      if (drop.state === 0) on++;
    }
    return on / all;
  }

  /** Samara clusters still hanging in the crown. */
  get samaras(): number {
    let on = 0;
    for (const drop of this.drops) if (drop.kind === "samaras" && drop.state === 0) on++;
    return on;
  }

  /** Bark nicks showing. */
  get nicks(): number {
    let shown = 0;
    for (let k = 0; k < NICKS.length; k++) if (this.bones[B_NICK + k]!.scale.x > 0.01) shown++;
    return shown;
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterial();
  }

  protected override onPoke(): void {
    this.pokeTime = 0;
    this.eyes.blink();
  }

  protected override onAlert(): void {
    // Game on: a quick double blink.
    this.eyes.blink(true);
  }

  protected override onRelease(): void {
    this.sinceRelease = 0;
  }

  protected override onCatch(): void {
    this.setMood("happy", 1.1);
    this.eyes.blink();
  }

  protected override onHurt(): void {
    this.ownMaterial();
    this.hurtFlash = 1;
    this.eyes.blink();
  }

  protected override onDie(): void {
    this.ownMaterial();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
    this.sinceRelease = -1;
    this.pokeTime = -1;
    this.spin.time = -1;
  }

  protected override onSettle(): void {
    this.pokeTime = -1;
    this.sinceRelease = -1;
    this.spin.time = -1;
    this.eyes.settle();
    this.eyes.pupils.visible = this.eyes.currentOpenness > 0.12;
  }

  private ownMaterial(): void {
    if (this.own) return;
    const sharedBody = assets().materials.body;
    const own = MATERIALS.body();
    this.content.traverse((node) => {
      const mesh = node as Mesh;
      if (mesh.isMesh && mesh.material === sharedBody) mesh.material = own;
    });
    this.own = own;
  }

  protected pose(f: PlantFrame): void {
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;
    const d = f.death;
    const dt = f.dt;
    const bones = this.bones;

    // --- Defeat: a shocked shudder, a last flurry of leaves, it keels over backwards and sinks.
    const shock = d > 0 ? 1 - window01(d, 0.05, 0.2) : 0;
    const collapse = easeInOutSine(window01(d, 0.08, 0.42));
    const keel = window01(d, 0.22, 0.36);
    const topple = d > 0 ? keel * keel * (1 + 0.1 * Math.sin(Math.PI * window01(d, 0.58, 0.14)) * (keel >= 1 ? -1 : 0)) : 0;
    const sink = Math.pow(window01(d, 0.6, 0.4), 2);
    const shudder = d > 0 ? Math.sin(t * 50) * 0.05 * shock : 0;
    const wilt = Math.max(f.wilt, collapse);

    // --- Planting: soil heaps up, a sprout shoots up, the crown pops and its leaves unfurl, the arms pop out, then a big crown shake.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const trunkT = growing ? easeOutBack(easeInOutSine(window01(g, 0.06, 0.62)), 1.5) : 1;
    const crownT = growing ? easeOutBack(window01(g, 0.26, 0.42), 2) : 1;
    const armT = growing ? easeOutBack(window01(g, 0.62, 0.32), 2.4) : 1;
    const unfurl = growing ? window01(g, 0.36, 0.8) : 1;
    const shakeK = growing ? window01(g, 1.08, 0.5) : 1;
    const shake = growing && shakeK > 0 && shakeK < 1 ? Math.sin(shakeK * Math.PI * 7) * Math.sin(shakeK * Math.PI) : 0;
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));

    const awake = (!growing || g > 0.95) && d < 0.45;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && d === 0;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[0]!);
        this.nextLook = 1.6;
      }
    }

    // --- Alert: squares up to the lane, eases in and out.
    const alertTarget = f.alert ? 1 : 0;
    this.alertAmount = dt > 0 ? damp(this.alertAmount, alertTarget, 4, dt) : alertTarget;
    const alert = this.alertAmount * (1 - collapse);

    // --- Arms and twist: rest / alert, then the throw (wind back, whip round, follow through), the catch and the poke.
    const [a0, a1] = this.arm;
    copyPose(a0, ARM_POSES.rest[0]!);
    copyPose(a1, ARM_POSES.rest[1]!);
    mixPose(a0, ARM_POSES.alert[0]!, alert);
    mixPose(a1, ARM_POSES.alert[1]!, alert);
    let yaw = YAW.alert * alert;
    let leanFwd = 0.05 * alert;
    let crouch = 0;
    let held = 0;
    let glint = 0;
    let twirl = 0;
    let whip = 0;
    let effort = 0;
    let shout = 0;
    const tw = f.charge > 0 ? (Math.asin(Math.min(1, f.charge)) * 2) / Math.PI : -1;
    if (tw >= 0) {
      this.sinceRelease = -1;
      held = easeOutBack(window01(tw, 0.02, 0.22), 2);
      glint = Math.sin(Math.PI * window01(tw, 0.18, 0.55));
      effort = 1;
      if (tw < WIND) {
        // Rear back like a discus thrower: crown twisted round, arm out behind, knees bent.
        const k = easeInOutSine(tw / WIND);
        mixPose(a0, ARM_POSES.cocked[0]!, k);
        mixPose(a1, ARM_POSES.cocked[1]!, k);
        yaw += (YAW.cocked - yaw) * k;
        leanFwd += (-0.22 - leanFwd) * k;
        crouch = k;
      } else {
        // Whip round, faster and faster, to let go out in front.
        const k = Math.pow((tw - WIND) / (1 - WIND), 2);
        copyPose(this.armTmp, ARM_POSES.cocked[0]!);
        copyPose(a0, mixPose(this.armTmp, ARM_POSES.release[0]!, k));
        copyPose(this.armTmp, ARM_POSES.cocked[1]!);
        copyPose(a1, mixPose(this.armTmp, ARM_POSES.release[1]!, k));
        yaw = YAW.cocked + (YAW.release - YAW.cocked) * k;
        leanFwd = -0.22 + 0.44 * k;
        crouch = 1 - k;
        whip = k;
      }
    } else if (this.sinceRelease >= 0) {
      // Follow through across the body, then settle back.
      const s = this.sinceRelease;
      const out = easeOutCubic(window01(s, 0, 0.16));
      const back = easeInOutSine(window01(s, 0.22, 0.6));
      for (const side of SIDES) {
        copyPose(this.armTmp, ARM_POSES.release[side]!);
        mixPose(this.armTmp, ARM_POSES.follow[side]!, out);
        mixPose(this.armTmp, this.arm[side], back);
        copyPose(this.arm[side], this.armTmp);
      }
      const y0 = YAW.release + (YAW.follow - YAW.release) * out;
      yaw = y0 + (yaw - y0) * back;
      leanFwd = (0.22 - 0.08 * out) * (1 - back) + leanFwd * back;
      whip = (1 - out) * (1 - back);
      shout = Math.sin(Math.PI * window01(s, 0, 0.45));
      if (dt > 0) this.sinceRelease += dt;
      if (this.sinceRelease > 0.9) this.sinceRelease = -1;
    }
    // Catch: snatch it out of the air, twirl it on the fingertips, show it off, tuck it away.
    const c = f.caught;
    if (c >= 0 && d === 0) {
      const free = tw < 0 && (this.sinceRelease < 0 || this.sinceRelease > 0.55) ? 1 : 0;
      const reach = easeOutCubic(window01(c, 0, 0.09)) * (1 - window01(c, 0.1, 0.18));
      const show = easeInOutSine(window01(c, 0.08, 0.26)) * (1 - easeInOutSine(window01(c, 0.66, 0.3)));
      mixPose(a0, ARM_POSES.catch[0]!, reach * free);
      mixPose(a0, ARM_POSES.show[0]!, show * free);
      mixPose(a1, ARM_POSES.show[1]!, show * free * 0.6);
      held = Math.max(held, free * (1 - easeInOutSine(window01(c, 0.7, 0.22))));
      twirl = easeOutCubic(window01(c, 0.06, 0.62)) * Math.PI * 6 * free;
      glint = Math.max(glint, 1 - window01(c, 0, 0.4));
    }
    // Poke: a pirouette like a little cyclone, a dizzy wobble, a shake to snap out of it.
    let spinAngle = 0;
    let flare = 0;
    let dizzy = 0;
    let recover = 0;
    const pk = this.pokeTime;
    if (pk >= 0) {
      spinAngle = easeInOutSine(window01(pk, 0, 0.62)) * Math.PI * 2;
      flare = Math.sin(Math.PI * window01(pk, 0, 0.62));
      dizzy = window01(pk, 0.5, 0.15) * (1 - window01(pk, 1.3, 0.2));
      recover = pk > 1.42 ? Math.sin(window01(pk, 1.42, 0.34) * Math.PI * 5) * (1 - window01(pk, 1.42, 0.34)) : 0;
      mixPose(a0, ARM_POSES.flare[0]!, flare);
      mixPose(a1, ARM_POSES.flare[1]!, flare);
      if (dt > 0) this.pokeTime += dt;
      if (this.pokeTime > 1.8) this.pokeTime = -1;
    }
    // Wilting: arms droop and the hands curl up.
    for (const arm of this.arm) {
      arm.lift -= 0.45 * wilt + 0.5 * collapse;
      arm.elbowLift -= 0.35 * wilt;
      arm.grip += 0.5 * wilt;
    }
    a0.lift += f.flinch * 0.25;
    a1.lift += f.flinch * 0.25;

    // --- Trunk: planted base (growth, squash, topple, spin), the face section and the top, leaning and twisting.
    const breath = Math.sin(t * (2 - 0.6 * f.wilt)) * m * (1 - 0.5 * f.wilt);
    const bounce = alert * Math.max(0, Math.sin(t * 7.5)) * 0.03 * Math.max(m, 0.4) * (1 - crouch);
    let leanX = leanFwd - 0.05 - 0.2 * f.recoil * 0.5 - 0.18 * f.flinch - 0.06 * f.wilt + shudder;
    let leanZ = f.wobble * 0.12 - 0.035 + 0.05 * f.wilt + Math.sin(t * 0.9) * 0.02 * m;
    leanX += Math.sin(t * 0.7) * 0.02 * m;
    if (dizzy > 0) {
      leanX += Math.cos(t * 8) * 0.09 * dizzy;
      leanZ += Math.sin(t * 8) * 0.09 * dizzy;
    }
    const t0 = bones[B_T0]!;
    t0.quaternion.setFromAxisAngle(TOPPLE_AXIS, topple * 1.18);
    t0.quaternion.multiply(_q.setFromAxisAngle(Y_AXIS, spinAngle + yaw * 0.15 + recover * 0.25));
    t0.quaternion.multiply(_q.setFromEuler(_e.set(leanZ * 0.4, 0, -leanX * 0.4)));
    const squash = f.squash * 0.08 + 0.12 * crouch * 0.5;
    const ts = Math.max(1e-3, trunkT);
    const stretch = growing ? 1 + (1 - Math.min(1, trunkT)) * 0.4 : 1;
    t0.scale.set(ts * (1 + squash * 0.7) / Math.sqrt(stretch), ts * stretch * (1 - squash + bounce), ts * (1 + squash * 0.7) / Math.sqrt(stretch));
    const t1 = bones[B_T1]!;
    t1.quaternion.setFromAxisAngle(Y_AXIS, yaw * 0.45);
    t1.quaternion.premultiply(_q.setFromEuler(_e.set(leanZ * 0.35, 0, -leanX * 0.35)));
    t1.scale.set(1 + 0.012 * breath, 1 - 0.008 * breath, 1 + 0.012 * breath);
    this.upperYaw = spinAngle + yaw * 0.6 + recover * 0.25;
    const t2 = bones[B_T2]!;
    t2.quaternion.setFromAxisAngle(Y_AXIS, yaw * 0.4);
    t2.quaternion.premultiply(_q.setFromEuler(_e.set(leanZ * 0.25 + 0.06 * f.wilt, 0, -leanX * 0.25 + 0.08 * f.wilt)));

    // Crown: sways a beat behind, shakes when planted, wobbles when poked, droops when wilting.
    const crown = bones[B_CROWN]!;
    const sway = Math.sin(t * 1.05 - 0.6) * 0.03 * m;
    crown.quaternion.setFromEuler(_e.set(sway * 0.7 + f.wobble * 0.15 + 0.12 * f.wilt + 0.25 * collapse, shake * 0.35 + recover * 0.3, -sway + whip * 0.08 - f.recoil * 0.06 + shake * 0.12 + 0.1 * f.wilt));
    const cs = Math.max(1e-3, crownT * (1 - 0.08 * f.wilt));
    crown.scale.set(cs * (1 + 0.012 * breath), cs * (1 - 0.01 * breath), cs * (1 + 0.012 * breath));
    // The leafy core thins out as the leaves fall, leaving bare twigs.
    bones[B_CORE]!.scale.setScalar(Math.max(1e-3, 1 - 0.75 * smoothstep(0.15, 0.9, wilt)));

    // Arms.
    const armS = Math.max(1e-3, armT);
    for (const side of SIDES) {
      const p = this.arm[side];
      const sgn = side === 0 ? 1 : -1;
      const [s, e, w] = B_ARM[side]!;
      const shoulder = bones[s]!;
      shoulder.quaternion.copy(BONE_REST_Q[s]!).multiply(_q.setFromAxisAngle(Y_AXIS, sgn * p.swing)).multiply(_q2.setFromAxisAngle(_v.set(0, 0, 1), p.lift));
      shoulder.scale.setScalar(armS);
      bones[e]!.quaternion.setFromAxisAngle(Y_AXIS, sgn * p.elbowSwing).multiply(_q2.setFromAxisAngle(_v.set(0, 0, 1), p.elbowLift));
      // The wrist keeps the palm roughly level, so the samara sits on it.
      bones[w]!.quaternion.setFromAxisAngle(_v.set(0, 0, 1), p.wrist - 0.75 * (p.lift + p.elbowLift)).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), sgn * 0.08 * Math.sin(t * 1.3 + side)));
    }
    const heldBone = bones[B_HELD]!;
    heldBone.scale.setScalar(Math.max(1e-3, held));
    heldBone.quaternion.copy(BONE_REST_LOCAL_Q[B_HELD]!).multiply(_q.setFromAxisAngle(Y_AXIS, twirl - whip * 0.6));

    // Band tails flutter, more in the whip.
    const tail = bones[B_TAIL]!;
    tail.quaternion.setFromEuler(_e.set(Math.sin(t * 5.3) * 0.12 * (m + whip), Math.sin(t * 7.1 + 1) * 0.15 * (m + whip * 2) - flare * 0.4, Math.sin(t * 4.2) * 0.1 * m + 0.3 * whip));

    // --- Leaves: rustle (more in a gust, a flinch, a shake or a whip), perk up when alert, flare in a spin, droop when wilting.
    const gust = smoothstep(0.55, 1, Math.sin(t * 0.37) * 0.5 + 0.5) * m;
    const rustle = 0.04 * m + 0.05 * gust + 0.3 * Math.min(1, Math.abs(f.flinch)) + 0.35 * Math.abs(shake) + 0.12 * whip + 0.15 * dizzy;
    for (let i = 0; i < CROWN_LEAVES.length; i++) {
      const drop = this.drops[i]!;
      if (drop.state !== 0) continue;
      const leaf = CROWN_LEAVES[i]!;
      const ph = leaf.phase;
      const rx = Math.sin(t * 2.3 + ph) * rustle + Math.sin(t * 5.7 + ph * 2) * rustle * 0.4;
      const lift = Math.sin(t * 1.7 + ph * 1.3) * rustle * 0.6 + 0.08 * alert + 0.18 * flare - 0.4 * f.wilt - 0.3 * collapse;
      drop.bone.position.copy(drop.rest.at);
      drop.bone.quaternion.copy(drop.rest.q).multiply(_q.setFromEuler(_e.set(rx, 0, lift)));
      drop.bone.scale.setScalar(growing ? Math.max(1e-3, easeOutBack(window01(g, 0.3 + 0.02 * (i % 8), 0.45), 1.8)) : 1);
    }
    // Samara clusters: a gentle pendulum, an occasional twirl, swung out by a pirouette.
    if (this.spin.time < 0 && m > 0 && d === 0 && dt > 0) {
      this.nextSpin -= dt;
      if (this.nextSpin <= 0) {
        this.spin.index = Math.floor(Math.random() * CLUSTERS.length);
        this.spin.time = 0;
        this.nextSpin = 4 + Math.random() * 5;
      }
    }
    if (this.spin.time >= 0) {
      if (dt > 0) this.spin.time += dt;
      if (this.spin.time > 1.2) this.spin.time = -1;
    }
    for (let k = 0; k < CLUSTERS.length; k++) {
      const drop = this.drops[CROWN_LEAVES.length + k]!;
      if (drop.state !== 0) continue;
      const twist = this.spin.time >= 0 && this.spin.index === k ? easeInOutSine(this.spin.time / 1.2) * Math.PI * 4 : 0;
      const swing = Math.sin(t * 1.6 + k * 2) * 0.08 * m + f.wobble * 0.2 + whip * 0.3 * Math.sin(t * 9 + k);
      drop.bone.position.copy(drop.rest.at);
      drop.bone.quaternion.setFromEuler(_e.set(swing + flare * 0.9 * Math.cos(CLUSTERS[k]!.az), twist + spinAngle * 0.3, Math.cos(t * 1.3 + k) * 0.06 * m + shake * 0.4 - flare * 0.9 * Math.sin(CLUSTERS[k]!.az)));
      drop.bone.scale.setScalar(growing ? Math.max(1e-3, easeOutBack(window01(g, 0.85 + 0.08 * k, 0.3), 2)) : 1);
    }

    // Bark nicks show, one by one, as it is eaten.
    for (let k = 0; k < NICKS.length; k++) {
      const show = clamp01((Math.max(f.wilt, d > 0 ? 1 : 0) - NICKS[k]!.at) / 0.06);
      bones[B_NICK + k]!.scale.setScalar(Math.max(1e-3, show > 0 ? easeOutBack(show, 2.2) : 0));
    }

    // --- Face: brows, grin, eyes.
    const hurtish = f.mood === "hurt" ? 1 : 0;
    const happy = f.mood === "happy" ? 1 : 0;
    const surprised = f.mood === "surprised" ? 1 : 0;
    const focus = Math.max(alert, effort);
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? -1 : 1;
      const bone = bones[B_BROW[k]!]!;
      let raise = 0.004 * happy + 0.016 * surprised + 0.012 * shock + 0.008 * hurtish - 0.012 * focus + 0.006 * dizzy * Math.sin(t * 8 + k * 3);
      // Determined: inner ends down (a V); worried and tired: inner ends up.
      let tilt = side * (-0.3 * focus + 0.35 * hurtish + 0.3 * f.wilt) + (dizzy > 0 ? side * 0.3 * dizzy * Math.sin(t * 6) : 0);
      if (happy && !focus) tilt -= side * 0.08;
      raise -= 0.006 * f.wilt;
      bone.position.copy(BONE_REST_LOCAL_P[B_BROW[k]!]!).addScaledVector(BROW_UP_LOCAL[k]!, raise);
      bone.quaternion.copy(BONE_REST_LOCAL_Q[B_BROW[k]!]!).multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), tilt));
    }
    // Mouth width and jaw: a relaxed grin, a gritty determined one when aiming, "hup!" on the throw, a big laugh when happy.
    let mouthW = 1;
    let jaw = 0.7;
    jaw += (0.15 - jaw) * focus;
    jaw += (1.15 - jaw) * happy * (1 - focus);
    jaw += (0.75 - jaw) * shout;
    mouthW -= 0.12 * shout;
    jaw += (1.2 - jaw) * Math.max(surprised, shock);
    mouthW += (0.55 - mouthW) * Math.max(surprised, shock);
    jaw += (0.12 - jaw) * hurtish;
    mouthW += (0.8 - mouthW) * hurtish;
    if (dizzy > 0) {
      jaw = 0.4 + 0.25 * Math.sin(t * 9);
      mouthW = 0.85 + 0.1 * Math.sin(t * 7);
    }
    jaw *= 1 - 0.5 * f.wilt;
    mouthW *= 1 - 0.15 * f.wilt;
    if (d > 0) {
      jaw = Math.max(0.05, jaw * (1 - collapse));
    }
    const mouth = bones[B_MOUTH]!;
    mouth.scale.set(Math.max(0.05, mouthW), 1, 1);
    bones[B_JAW]!.scale.set(1, Math.max(0.03, jaw), 1);

    // --- Leaf shader: drying, unfurling, flutter and grip.
    const lu = this.leafMat.leaf;
    lu.uWilt.value = wilt;
    lu.uGrow.value = unfurl;
    lu.uTime.value = t;
    lu.uFlutter.value = (0.04 * m + 0.6 * rustle * 0.15) * (1 - 0.6 * f.wilt);
    lu.uGrip.value.set(a0.grip, a1.grip);

    // The glint: a sparkle on the samara in hand.
    this.glint.visible = glint > 0.02 && held > 0.05 && d === 0;
    this.glintMat.opacity = Math.min(1, glint * 1.4);
    this.glint.scale.setScalar(0.22 * (0.4 + 0.6 * glint));
    this.glintMat.rotation = t * 2.2;

    // Sinking away at the end of the defeat animation.
    this.content.position.y = -0.5 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.6 * sink));

    // Colour: bark dulls as it wilts, with a pale flash when bitten.
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 6);
    if (this.own) {
      this.own.color.copy(WHITE).lerp(WILT_TINT, wilt);
      const flash = this.hurtFlash * this.hurtFlash * 0.3;
      this.own.emissive.copy(WILT_GLOW).multiplyScalar(wilt * 1.4).add(_flash.setRGB(flash, flash * 0.85, flash * 0.8));
    }

    // Eyes: bright and open; squinting with glee; narrowed when squaring up; squeezed shut when hurt; tired when wilting.
    const tired = 1 - 0.45 * f.wilt;
    const deathLids = d > 0 ? (1 - collapse) * (1 + shock * 0.3) : 1;
    let openness = MOOD_OPENNESS[f.mood] * (surprised ? 1 : tired);
    if (focus > 0.3 && f.mood !== "hurt") openness = Math.min(openness, 0.5);
    if (dizzy > 0) openness = 0.62;
    this.eyes.baseOpenness = awake ? Math.min(1, openness * deathLids) : 0;
    const threat = this.threat;
    if (!awake || this.eyes.baseOpenness < 0.2) {
      // Shut eyes look straight ahead, so the pupils stay tucked under the lids.
      this.eyes.lookAt(EYE_REST);
      this.nextLook = Math.min(this.nextLook, 0.3);
    } else if (dizzy > 0) {
      // Eyes rolling round in circles.
      this.eyes.lookAt(_look.set(1, 0.55 * Math.sin(t * 9), 0.55 * Math.cos(t * 9)));
      this.nextLook = 0.6;
    } else if (awake && threat && d === 0) {
      this.lookAt(_look.copy(threat).sub(EYES_AT));
      this.nextLook = 0.8;
    } else if (awake && c >= 0 && c < 0.7) {
      // Admiring the samara it just caught.
      this.lookAt(_look.set(-0.3, 0.6, 1));
      this.nextLook = 0.6;
    } else if (awake && m > 0 && d === 0) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        const look = LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
        // A wilting plant keeps its eyes down.
        this.lookAt(_look.copy(look).add(_v.set(0, -0.7 * f.wilt, 0)));
        this.nextLook = 2 + Math.random() * 3.2;
      }
    }
    this.eyes.update(dt, Math.max(m, threat ? 1 : 0));
    // The glossy lenses stand a little proud of the eyeball: hide them when the lids are down.
    this.eyes.pupils.visible = this.eyes.currentOpenness > 0.12;

    // --- Falling leaves and samaras: they let go in their turn (all of them in the defeat flurry) and drift down.
    // In the defeat flurry every leaf lets go at once and they fall fast, so all have landed before it sinks.
    this.updateDrops(Math.max(f.wilt, window01(d, 0.03, 0.22) * 1.05), dt, d > 0 ? 2.2 : 1);
  }

  private updateDrops(level: number, dt: number, speed: number): void {
    for (const drop of this.drops) {
      if (drop.state !== 0 && level < drop.order - 0.04) {
        // Healed (or reset): back on the tree.
        drop.parent.add(drop.bone);
        drop.bone.position.copy(drop.rest.at);
        drop.bone.quaternion.copy(drop.rest.q);
        drop.bone.scale.setScalar(1);
        drop.state = 0;
        continue;
      }
      if (drop.state === 0 && level > drop.order) {
        this.body.attach(drop.bone);
        drop.from.at.copy(drop.bone.position);
        drop.from.q.copy(drop.bone.quaternion);
        drop.bone.scale.setScalar(1);
        drop.state = 1;
        drop.time = 0;
      }
      if (drop.state === 1) {
        drop.time += dt * speed;
        const duration = drop.kind === "leaf" ? LEAF_FALL : SAMARA_FALL;
        if (dt === 0 || drop.time >= duration) drop.state = 2;
      }
      if (drop.state === 2) {
        drop.bone.position.copy(drop.ground.at);
        drop.bone.quaternion.copy(drop.ground.q);
        continue;
      }
      if (drop.state !== 1) continue;
      const duration = drop.kind === "leaf" ? LEAF_FALL : SAMARA_FALL;
      const s = clamp01(drop.time / duration);
      const ease = easeInOutSine(s);
      const p = drop.bone.position.copy(drop.from.at).lerp(drop.ground.at, ease);
      if (drop.kind === "leaf") {
        // A leaf see-saws down, rocking from side to side.
        p.y = drop.from.at.y + (drop.ground.at.y - drop.from.at.y) * Math.pow(s, 1.25);
        p.x += Math.sin(drop.time * 6 + drop.phase) * 0.07 * (1 - s);
        p.z += Math.cos(drop.time * 5 + drop.phase) * 0.05 * (1 - s);
        drop.bone.quaternion.copy(drop.from.q).slerp(drop.ground.q, ease).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), Math.sin(drop.time * 8 + drop.phase) * 0.7 * (1 - s)));
      } else {
        // Samaras helicopter down, spinning.
        p.y = drop.from.at.y + (drop.ground.at.y - drop.from.at.y) * s;
        drop.bone.quaternion.copy(drop.from.q).slerp(drop.ground.q, ease).premultiply(_q.setFromAxisAngle(Y_AXIS, drop.time * 16 * (1 - s * 0.5)));
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.leafMat.dispose();
    this.glintMat.dispose();
    this.own?.dispose();
  }
}

/** Each bone's rest transform relative to its parent (what the pose builds on). */
const BONE_REST_LOCAL_Q: readonly Quaternion[] = BONES.map((spec) => (spec.parent < 0 ? spec.q.clone() : BONES[spec.parent]!.q.clone().invert().multiply(spec.q)));
const BONE_REST_LOCAL_P: readonly Vector3[] = BONES.map((spec) => (spec.parent < 0 ? spec.at.clone() : spec.at.clone().sub(BONES[spec.parent]!.at).applyQuaternion(BONES[spec.parent]!.q.clone().invert())));
/** Shoulders turn from their rest frame (relative to the face bone, which has no rest rotation). */
const BONE_REST_Q: readonly Quaternion[] = BONE_REST_LOCAL_Q;
/** Which way is "up" for each brow, in its parent's space. */
const BROW_UP_LOCAL = BROW_RESTS.map((rest) => rest.up.clone());

/** Model-space bounds for picking: the trunk and arms, and the crown. */
const HIT_VOLUMES = [new Box3(new Vector3(-0.42, 0, -0.42), new Vector3(0.5, 0.86, 0.46)), new Box3(new Vector3(-0.52, 0.8, -0.52), new Vector3(0.52, 1.42, 0.52))];

export const MAPLE_CYCLONE: PlantSpecies = {
  id: "maple-cyclone",
  name: "Maple Cyclone",
  blurb: "A sporty maple sapling that hurls whirling samaras down its lane like boomerangs, slicing zombies on the way out and again on the way back.",
  createModel: () => new MapleCycloneModel(),
  fieldScale: 1.2,
  combat: {
    maxHealth: 100,
    front: 0.63,
    attack: { damage: 14, interval: 2.6, projectileSpeed: 8.5, projectile: "samara", boomerang: { range: 12 } },
  },
  seed: { cost: 150, cooldown: 8 },
  hitVolumes: HIT_VOLUMES,
  portrait: {
    camera: new Vector3(1.2, 1.25, 2.0),
    target: new Vector3(0.05, 0.8, 0.07),
    fov: 34,
  },
};
