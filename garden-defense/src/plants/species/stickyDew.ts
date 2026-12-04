import {
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshPhongMaterial,
  type MeshToonMaterial,
  Object3D,
  OctahedronGeometry,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { cartoon } from "../../render/materials.ts";
import { clamp01, easeInOutSine, easeOutBack, easeOutCubic, window01 } from "../../utils/easing.ts";
import { damp } from "../../utils/math.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { blossomGeometry } from "../parts/blossom.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { soilMoundGeometry } from "../parts/soil.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import type { PlantMood, PlantSpecies } from "../types.ts";

/**
 * STICKY DEW: a Cape sundew (Drosera capensis) character.
 *
 * A rosette of long, strap-like leaves rises and arches out of a soil mound.
 * Every leaf is furred with fine red glandular tentacles, each holding up a
 * glistening bead of sticky mucilage that sparkles in the sun. The leaves
 * are green at the base and blush to crimson towards their tips; one curls
 * like a beckoning finger and a slender stalk carries little pink flowers.
 * In the middle sits the hero: a plump bud with a sticky "hairdo", big sly
 * eyes and a lopsided grin.
 *
 * Personality: a playful little trickster with sticky fingers. It drums its
 * curled leaf, licks its lips when a zombie wanders into its lane, rears its
 * throwing leaf back while a big glob beads up at the tip, then flicks it
 * down the lane with a cheeky follow-through.
 *
 * Damage is never shown as numbers: the dew dries up drop by drop, the
 * tentacles go bald, the leaves droop, brown and curl. Defeat: it curls up
 * into a tight fist and shrivels away into the soil.
 *
 * Draw calls: soil, leaves (one skinned mesh with the head, brows, tongue and
 * flower stalk), tentacles and dew (skinned to the same skeleton), pupils and
 * lids, plus the loaded glob while it winds up a shot.
 */

const C = {
  browDark: 0x4a0c20,
  petiole: 0x5fa83f,
  petioleLight: 0x86c457,
  blade: 0x6fbd45,
  bladeUnder: 0x9fcf74,
  blush: 0xe8484a,
  crimson: 0xb3172f,
  rim: 0x8c1027,
  tentacle: 0xe2445a,
  tentacleTip: 0xc8152f,
  gland: 0x8a0a20,
  dew: 0xf4fbff,
  dewTint: 0xffd6e4,
  goo: 0xffe9f0,
  gooTint: 0xff6f9a,
  dewGlow: 0x2a2630,
  headBase: 0x5aa33e,
  head: 0x8fd15a,
  headTop: 0xd84a4a,
  headCap: 0xb51e38,
  muzzle: 0xc6ec8e,
  cheek: 0xff7f98,
  mouth: 0x3c0d1b,
  mouthLip: 0x6e1a2c,
  tongue: 0xff7d9b,
  tongueDeep: 0xe0466f,
  brow: 0x7a1428,
  lid: 0x92d160,
  lash: 0x5e1424,
  iris: 0xc98a12,
  tooth: 0xfffbf0,
  scape: 0x5f9e3c,
  scapeTip: 0xc0413f,
  petal: 0xff8fc0,
  petalTip: 0xffd6ea,
  heart: 0xffd23e,
  sepal: 0x4f9a3f,
  bud: 0xf07aa8,
} as const;

/** How the plant's colours turn as it dries out: a dull, dry tan multiplies in, with a warm lift. */
const WILT_TINT = new Color(0xc7a06a);
const WILT_GLOW = new Color(0x2a1a06);
const TENTACLE_WILT = new Color(0xa8825a);
const WHITE = new Color(0xffffff);
const _flash = new Color();

// --- Layout (model space; the plant faces +X, the camera sits towards +Z) ----------

/** Azimuth (from +X towards +Z) the face looks along: down the lane and towards the player. */
const FACE_AZ = 0.92;
const HEAD_Y = 0.39;
/** The head tips its face up (radians) so it reads from the high game camera. */
const HEAD_TILT = 0.36;
const HEAD_R = 0.24;
const HEAD_RY = 0.222;
const NECK_Y = 0.05;
const EYE_R = 0.094;
const EYE_DELTA = 0.41;
const EYE_EL = 0.2;
/** Upward tilt of the open eyes (in the eye frame's XY plane). */
const EYE_FACE_ANGLE = 0.12;
const MOUTH_EL = -0.27;
const MOUTH_HALF = 0.52;
const BROW_EL = 0.6;
const BASE_Y = 0.07;
const GROW_SECONDS = 1.7;

/** Joints along each leaf (fraction of its length). */
const JOINTS = [0, 0.2, 0.36, 0.5, 0.63, 0.75, 0.87, 1] as const;
const J = JOINTS.length;
/** Where the blade (and the tentacles) start; below is the bare petiole. */
const PETIOLE = 0.3;
/** Fiddlehead coil (radians, whole leaf) of a leaf that has not unfurled yet. */
const COIL_MAX = 5.4;

type LeafRole = "back" | "side" | "front" | "hand" | "throw";

/** The throwing leaf's two extremes (lean, arch, curl): cocked back with the glob, and flung out over the lane. */
const THROW_COCKED = { lean: -0.9, arch: 1.1, curl: 0.35 } as const;
const THROW_FLUNG = { lean: 0.95, arch: 0.25, curl: -0.3 } as const;

interface LeafDef {
  /** Azimuth of the leaf, from +X towards +Z. */
  readonly az: number;
  readonly length: number;
  readonly width: number;
  /** Rest lean from vertical at the base (outward). */
  readonly lean: number;
  /** Rest outward arch along the leaf (radians, total). */
  readonly arch: number;
  /** Rest inward curl of the tip (radians, total). */
  readonly curl: number;
  readonly role: LeafRole;
  /** Order in which leaves unfurl when planted (0 first). */
  readonly unfurl: number;
}

const LEAVES: readonly LeafDef[] = [
  { az: Math.PI + 0.45, length: 1.0, width: 0.13, lean: 0.1, arch: 1.0, curl: 0.35, role: "back", unfurl: 0 },
  { az: Math.PI - 0.5, length: 0.96, width: 0.13, lean: 0.14, arch: 1.05, curl: 0.3, role: "back", unfurl: 1 },
  { az: -1.85, length: 0.88, width: 0.125, lean: 0.3, arch: 1.25, curl: 0.3, role: "side", unfurl: 2 },
  { az: 2.2, length: 0.74, width: 0.12, lean: 0.55, arch: 1.3, curl: 0.25, role: "side", unfurl: 3 },
  { az: 1.0, length: 0.66, width: 0.12, lean: 0.95, arch: 0.95, curl: 0.3, role: "front", unfurl: 5 },
  { az: -1.0, length: 0.72, width: 0.12, lean: 0.7, arch: 1.2, curl: 0.25, role: "front", unfurl: 4 },
  { az: 0.32, length: 0.56, width: 0.115, lean: 1.12, arch: -0.1, curl: 2.3, role: "hand", unfurl: 6 },
  { az: -0.3, length: 0.88, width: 0.13, lean: 0.3, arch: 1.15, curl: 0.4, role: "throw", unfurl: 7 },
];
const THROW = LEAVES.findIndex((l) => l.role === "throw");

/** Scape (flower stalk) rest curve, base first. */
const SCAPE_POINTS = [
  new Vector3(-0.04, 0.07, -0.05),
  new Vector3(-0.13, 0.42, -0.12),
  new Vector3(-0.14, 0.82, -0.12),
  new Vector3(-0.07, 1.06, -0.07),
  new Vector3(0.02, 1.13, -0.03),
  new Vector3(0.08, 1.08, 0.0),
];
const SCAPE_JOINTS = [0, 0.4, 0.72, 1] as const;

// Bone layout of the shared skeleton.
const B_NECK = 0;
const B_HEAD = 1;
const B_BROW = [2, 3] as const;
const B_TONGUE = 4;
const B_SCAPE = 5;
const B_LEAF = B_SCAPE + SCAPE_JOINTS.length;
const BONE_COUNT = B_LEAF + LEAVES.length * J;
const leafBone = (leaf: number, joint: number) => B_LEAF + leaf * J + joint;

// --- Joint weights ------------------------------------------------------------------

function normalized(fn: (t: number, dt: number) => number): number[] {
  const w = JOINTS.map((t, k) => (k === 0 ? 0 : fn(t, t - JOINTS[k - 1]!)));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}
/** Outward arch: spread along the leaf, a little stronger towards the tip. */
const ARCH_W = normalized((t, dt) => dt * (0.35 + t));
/** Inward tip curl: only the outer part of the blade. */
const CURL_W = normalized((t, dt) => dt * smoothstep(0.4, 1, t));
/** Fiddlehead coil: tight at the tip, loose at the base. */
const COIL_W = normalized((t, dt) => dt * (0.25 + 1.6 * t * t));

/**
 * Skin weights at curve position t of a jointed chain: each segment belongs to
 * the bone at its start, blending half-and-half with its neighbours at the
 * joints so bends stay smooth.
 */
function chainWeights(t: number, joints: readonly number[], first: number, out: [number, number, number, number, number, number]): void {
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
}

const _w: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

/** Adds skinIndex/skinWeight to a geometry from a per-vertex chain position (or one rigid bone). */
function skin(g: BufferGeometry, weights: (i: number) => [number, number, number, number, number, number] | number): BufferGeometry {
  const count = g.attributes.position!.count;
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const w = weights(i);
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

/** Fills the per-vertex shimmer attributes: where the part grows from, and (tipness, phase, order). */
function shimmerAttributes(g: BufferGeometry, root: Vector3, tipness: (p: Vector3) => number, phase: number, order: number): BufferGeometry {
  const pos = g.attributes.position!;
  const roots = new Float32Array(pos.count * 3);
  const info = new Float32Array(pos.count * 3);
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    roots.set([root.x, root.y, root.z], i * 3);
    info.set([tipness(p), phase, order], i * 3);
  }
  g.setAttribute("aRoot", new BufferAttribute(roots, 3));
  g.setAttribute("aInfo", new BufferAttribute(info, 3));
  return g;
}

/** Up-axis aligned to `dir`, positioned at `at`. */
function orient(dir: Vector3, at: Vector3, scale = new Vector3(1, 1, 1)): Matrix4 {
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
  return new Matrix4().compose(at, q, scale);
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

/** A tube with a tapering radius along a list of points (closed at the tip). */
function taperedTube(points: readonly Vector3[], radius: (t: number) => number, segments: number, radial: number, color: (t: number, out: Color) => void): BufferGeometry {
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
      // Parallel transport: keep the ring from twisting.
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

// --- Leaves --------------------------------------------------------------------------

const LEAF_ROWS = 28;
const LEAF_SIDES = 8;

/** The leaf's bind-pose frame: straight up from its base, X across, Z towards the plant's centre (its upper face). */
function leafFrame(def: LeafDef): { base: Vector3; x: Vector3; y: Vector3; z: Vector3; q: Quaternion } {
  const out = new Vector3(Math.cos(def.az), 0, Math.sin(def.az));
  const base = out.clone().multiplyScalar(0.06).setY(BASE_Y);
  const x = new Vector3(-Math.sin(def.az), 0, Math.cos(def.az));
  const y = new Vector3(0, 1, 0);
  const z = new Vector3().crossVectors(x, y);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  return { base, x, y, z, q };
}

/** Half-width and half-thickness of a leaf at t: a narrow petiole, a long strap blade, a rounded tip. */
function leafSection(t: number, width: number): { hw: number; ht: number; cup: number } {
  const blade = smoothstep(PETIOLE - 0.02, PETIOLE + 0.12, t);
  const tip = t > 0.9 ? Math.sqrt(Math.max(0, 1 - ((t - 0.9) / 0.1) ** 2)) : 1;
  // A wide, sheathing base that hugs the neck, a slim petiole, then the strap blade.
  const sheath = 0.014 * (1 - smoothstep(0, 0.14, t));
  const hw = (0.013 + sheath + 0.004 * Math.min(1, t / PETIOLE) + (width / 2 - 0.017) * blade) * tip;
  const ht = (0.011 - 0.0045 * blade) * Math.max(0.15, tip);
  return { hw, ht, cup: 0.32 * hw * blade };
}

/** Local (leaf-frame) point on the leaf surface: s across (−1..1 at the margins), on the upper or lower face. */
function leafLocal(t: number, alpha: number, def: LeafDef, out: Vector3): Vector3 {
  const { hw, ht, cup } = leafSection(t, def.width);
  const ca = Math.cos(alpha);
  return out.set(hw * ca, t * def.length, ht * Math.sin(alpha) + cup * ca * ca);
}

function buildLeaf(def: LeafDef, leafIndex: number): BufferGeometry {
  const f = leafFrame(def);
  const rows = LEAF_ROWS + 1;
  const positions = new Float32Array(rows * LEAF_SIDES * 3);
  const colors = new Float32Array(rows * LEAF_SIDES * 3);
  const p = new Vector3();
  const c = new Color();
  const green = new Color(C.blade);
  const under = new Color(C.bladeUnder);
  const tChain: number[] = [];
  for (let i = 0; i < rows; i++) {
    // Rows bunch up towards the tip, where the leaf curls tightest.
    const t = 1 - Math.pow(1 - i / LEAF_ROWS, 1.25);
    for (let j = 0; j < LEAF_SIDES; j++) {
      const alpha = (j / LEAF_SIDES) * Math.PI * 2;
      leafLocal(t, alpha, def, p);
      const k = (i * LEAF_SIDES + j) * 3;
      const world = f.base.clone().addScaledVector(f.x, p.x).addScaledVector(f.y, p.y).addScaledVector(f.z, p.z);
      positions.set([world.x, world.y, world.z], k);
      // Colour: green petiole, a green blade blushing red to a crimson tip; paler underneath, an inked red margin.
      const upper = Math.max(0, Math.sin(alpha));
      const margin = Math.abs(Math.cos(alpha));
      c.set(C.petiole).lerp(_c1.set(C.petioleLight), 0.35 * (1 - margin));
      c.lerp(green, smoothstep(PETIOLE - 0.05, PETIOLE + 0.1, t));
      c.lerp(under, (1 - upper) * 0.4 * smoothstep(0.25, 0.5, t));
      // Green most of the way (so the red tentacles pop), then a quick blush to a crimson tip.
      const blush = smoothstep(0.55, 0.88, t) * (0.6 + 0.4 * upper);
      c.lerp(_c1.set(C.blush), blush * 0.8);
      c.lerp(_c1.set(C.crimson), smoothstep(0.8, 1, t) * (0.65 + 0.35 * upper));
      c.lerp(_c1.set(C.rim), smoothstep(0.8, 1, margin) * smoothstep(PETIOLE, PETIOLE + 0.2, t) * 0.45);
      c.offsetHSL(0, 0, (valueNoise3(world.x * 30, world.y * 30, world.z * 30, 7) - 0.5) * 0.05);
      colors.set([c.r, c.g, c.b], k);
      tChain.push(t);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < LEAF_ROWS; i++) {
    for (let j = 0; j < LEAF_SIDES; j++) {
      const a = i * LEAF_SIDES + j;
      const b = (i + 1) * LEAF_SIDES + j;
      const cc = i * LEAF_SIDES + ((j + 1) % LEAF_SIDES);
      const d = (i + 1) * LEAF_SIDES + ((j + 1) % LEAF_SIDES);
      index.push(a, b, cc, b, d, cc);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(positions, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return skin(g, (i) => {
    chainWeights(tChain[i]!, JOINTS, leafBone(leafIndex, 0), _w);
    return _w;
  });
}

const _c1 = new Color();

// --- Tentacles and dew ---------------------------------------------------------------

interface Tentacle {
  /** Bind-space base, direction, length, droplet radius. */
  base: Vector3;
  dir: Vector3;
  length: number;
  drop: number;
  /** Skinning: a leaf chain position, or a rigid bone. */
  skin: number | { leaf: number; t: number };
  phase: number;
  order: number;
}

const STALK = (() => {
  const g = new CylinderGeometry(0.0028, 0.0042, 1, 3, 1, true);
  g.translate(0, 0.5, 0);
  return g;
})();
/** Low-poly solids with smooth (radial) normals: they read as round at the size they are drawn. */
function smoothSolid(g: BufferGeometry): BufferGeometry {
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  const merged = mergeVertices(g);
  const pos = merged.attributes.position!;
  const normals = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const n = new Vector3().fromBufferAttribute(pos, i).normalize();
    normals.set([n.x, n.y, n.z], i * 3);
  }
  merged.setAttribute("normal", new BufferAttribute(normals, 3));
  return merged;
}
const GLAND = smoothSolid(new OctahedronGeometry(0.0062, 0));

/**
 * A droplet is a camera-facing quad (a sphere impostor): the dew shader turns
 * it towards the viewer and shades it as a perfect little glass bead, so
 * hundreds of round, glossy drops cost two triangles each. `aCorner` holds
 * the corner (xy) and the radius (z).
 */
function dropQuad(center: Vector3, radius: number): BufferGeometry {
  const g = new BufferGeometry();
  const p = [center.x, center.y, center.z];
  g.setAttribute("position", new BufferAttribute(new Float32Array([...p, ...p, ...p, ...p]), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute("aCorner", new BufferAttribute(new Float32Array([-1, -1, radius, 1, -1, radius, 1, 1, radius, -1, 1, radius]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
const DROP_VERTICES = 4;

function leafTentacles(def: LeafDef, leafIndex: number, rng: Random): Tentacle[] {
  const f = leafFrame(def);
  const list: Tentacle[] = [];
  const toWorld = (local: Vector3) => f.base.clone().addScaledVector(f.x, local.x).addScaledVector(f.y, local.y).addScaledVector(f.z, local.z);
  const dirWorld = (local: Vector3) => new Vector3().addScaledVector(f.x, local.x).addScaledVector(f.y, local.y).addScaledVector(f.z, local.z).normalize();
  const add = (t: number, local: Vector3, dir: Vector3, length: number, drop: number) => {
    list.push({
      base: toWorld(local),
      dir: dirWorld(dir),
      length: length * rng.range(0.85, 1.15),
      drop: drop * rng.range(0.88, 1.12),
      skin: { leaf: leafIndex, t },
      phase: rng.next(),
      order: rng.range(0.1, 1),
    });
  };
  const rows = Math.round(def.length * 15);
  for (let r = 0; r < rows; r++) {
    const t = PETIOLE + 0.12 + ((0.9 - PETIOLE - 0.12) * (r + rng.range(0.1, 0.9))) / rows;
    const { hw, ht, cup } = leafSection(t, def.width);
    const reach = 0.75 + 0.5 * t; // longer towards the tip
    for (const side of [-1, 1]) {
      // Marginal tentacles: the longest, splaying out sideways.
      add(t, new Vector3(side * hw * 0.92, t * def.length, ht * 0.4 + cup * 0.85), new Vector3(side * 0.8, 0.18 + 0.3 * t, 0.55), 0.05 * reach, 0.021);
    }
    // Shorter ones on the face of the blade.
    for (const lane of r % 2 === 0 ? [-0.5, 0.15] : [-0.15, 0.5]) {
      const across = lane + rng.range(-0.08, 0.08);
      add(t, new Vector3(across * hw, t * def.length + 0.01, ht + cup * across * across), new Vector3(across * 0.6, 0.3, 1), 0.03 * reach, 0.017);
    }
  }
  // A little fan at the tip.
  for (const [sx, len] of [
    [-0.55, 0.05],
    [0, 0.058],
    [0.55, 0.05],
  ] as const) {
    const t = 0.955;
    const { hw, ht } = leafSection(t, def.width);
    add(t, new Vector3(sx * hw * 0.8, t * def.length, ht), new Vector3(sx, 0.95, 0.5), len, 0.026);
  }
  return list;
}

/** Appends a tentacle (stalk + gland) and its droplet to the builders. */
function addTentacle(tentacles: PartBuilder, dew: PartBuilder, tn: Tentacle): void {
  const weights = (): [number, number, number, number, number, number] | number => {
    if (typeof tn.skin === "number") return tn.skin;
    chainWeights(tn.skin.t, JOINTS, leafBone(tn.skin.leaf, 0), _w);
    return _w;
  };
  const w = weights();
  const tip = tn.base.clone().addScaledVector(tn.dir, tn.length);
  const stalk = STALK.clone().applyMatrix4(orient(tn.dir, tn.base, new Vector3(1, tn.length, 1)));
  paint(stalk, (p, out) => {
    const k = clamp01(p.distanceTo(tn.base) / tn.length);
    out.set(C.tentacle).lerp(_c1.set(C.tentacleTip), k);
  });
  shimmerAttributes(stalk, tn.base, (p) => clamp01(p.distanceTo(tn.base) / tn.length), tn.phase, tn.order);
  tentacles.add(skin(stalk, () => w));
  const gland = GLAND.clone().applyMatrix4(new Matrix4().makeTranslation(tip.x, tip.y, tip.z));
  shimmerAttributes(gland, tn.base, () => 1, tn.phase, tn.order);
  tentacles.add(skin(gland, () => w), { color: C.gland });
  // The droplet sits over the gland, swelling out a little past it.
  const center = tip.clone().addScaledVector(tn.dir, tn.drop * 0.35);
  const drop = dropQuad(center, tn.drop);
  shimmerAttributes(drop, center, () => 1, tn.phase, tn.order);
  dew.add(skin(drop, () => w));
}

// --- Head ------------------------------------------------------------------------------

/** A point on the bud-shaped head (head space: centre at the origin). */
function headPoint(az: number, el: number, out: Vector3): Vector3 {
  const ce = Math.cos(el);
  const se = Math.sin(el);
  // Slightly narrower at the top (a bud) and tucked in at the chin.
  const rh = HEAD_R * (1 - 0.13 * Math.max(0, se) ** 2 - 0.06 * Math.max(0, -se) ** 2);
  return out.set(rh * ce * Math.cos(az), HEAD_RY * se, rh * ce * Math.sin(az));
}

const _hp = new Vector3();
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

function headColor(az: number, el: number, out: Color): Color {
  const d = fromFace(az);
  out.set(C.headBase).lerp(_c1.set(C.head), smoothstep(-1.2, -0.45, el));
  // A crimson-blushed crown, like the leaf tips.
  out.lerp(_c1.set(C.headTop), smoothstep(0.35, 0.95, el) * 0.8);
  out.lerp(_c1.set(C.headCap), smoothstep(0.95, 1.4, el) * 0.7);
  // A paler muzzle round the grin.
  const muzzle = Math.exp(-((d / 0.62) ** 2) - ((el - MOUTH_EL) / 0.24) ** 2);
  out.lerp(_c1.set(C.muzzle), muzzle * 0.65);
  for (const side of [-1, 1]) {
    const cheek = Math.exp(-(((d - side * 0.62) / 0.17) ** 2) - ((el + 0.1) / 0.12) ** 2);
    out.lerp(_c1.set(C.cheek), cheek * 0.6);
  }
  out.offsetHSL(0, 0, (valueNoise3(Math.cos(az) * 5, el * 5, Math.sin(az) * 5, 3) - 0.5) * 0.04);
  return out;
}

function buildHeadBody(): BufferGeometry {
  const nAz = 34;
  const nEl = 22;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const c = new Color();
  const n = new Vector3();
  for (let i = 0; i <= nEl; i++) {
    const el = -Math.PI / 2 + (Math.PI * i) / nEl;
    for (let j = 0; j < nAz; j++) {
      const az = (j / nAz) * Math.PI * 2;
      headPoint(az, el, _hp);
      headNormal(az, el, n);
      if (i === 0) n.set(0, -1, 0);
      if (i === nEl) n.set(0, 1, 0);
      positions.push(_hp.x, _hp.y + HEAD_Y, _hp.z);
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
      const d = a + nAz;
      const e = b + nAz;
      index.push(a, d, b, b, d, e);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  return skin(g, () => B_HEAD);
}

/** The grin's centre line (elevation on the head) across it, u = −1..1. */
const mouthCentre = (u: number) => MOUTH_EL + 0.09 * u * u + 0.1 * u + 0.06 * Math.max(0, u) ** 3;
/** Half the grin's opening (radians of elevation): widest just off-centre, pinched at the corners. */
const mouthHalf = (u: number) => 0.05 * Math.pow(Math.max(0, 1 - u * u), 0.6) * (0.85 + 0.25 * u) + 0.007;

/** Mouth: a lopsided, sly grin with one corner hitched up, a peek of tongue and a snaggletooth. */
function buildMouth(): BufferGeometry {
  const cols = 18;
  const rows = 4;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const c = new Color();
  const n = new Vector3();
  for (let j = 0; j <= cols; j++) {
    const u = -1 + (2 * j) / cols;
    const d = u * MOUTH_HALF;
    // Centre line: a wide grin whose +u corner is hitched right up (the smirk).
    const centre = mouthCentre(u);
    const half = mouthHalf(u);
    for (let i = 0; i <= rows; i++) {
      const v = i / rows; // 0 top lip → 1 bottom lip
      const el = centre + half * (1 - 2 * v) * (v < 0.5 ? 0.8 : 1);
      const az = FACE_AZ + d;
      headPoint(az, el, _hp);
      headNormal(az, el, n);
      _hp.addScaledVector(n, 0.0035);
      positions.push(_hp.x, _hp.y + HEAD_Y, _hp.z);
      normals.push(n.x, n.y, n.z);
      const edge = Math.max(smoothstep(0.75, 1, Math.abs(u)), i === 0 || i === rows ? 1 : 0);
      c.set(C.mouth);
      // A tongue peeks out on the low, open side of the grin.
      const tongue = Math.exp(-(((u - 0.12) / 0.4) ** 2)) * smoothstep(0.45, 1, v);
      c.lerp(_c1.set(C.tongueDeep), tongue * 0.85);
      c.lerp(_c1.set(C.mouthLip), edge * 0.6);
      colors.push(c.r, c.g, c.b);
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
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(index);
  // Make sure the strip faces outwards whatever the winding came out as.
  const nTest = new Vector3();
  g.computeVertexNormals();
  nTest.fromBufferAttribute(g.attributes.normal!, Math.floor(cols / 2) * stride + 2);
  headNormal(FACE_AZ, MOUTH_EL, n);
  if (nTest.dot(n) < 0) {
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const tmp = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, tmp);
    }
  }
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  b.add(skin(g, () => B_HEAD));
  // A cheeky little snaggletooth hanging from the top lip.
  const u = -0.36;
  const az = FACE_AZ + u * MOUTH_HALF;
  const top = mouthCentre(u) + mouthHalf(u) * 0.8;
  headPoint(az, top, _hp);
  headNormal(az, top, n);
  const down = headPoint(az, top - 0.05, new Vector3()).sub(_hp).normalize();
  const tooth = new SphereGeometry(1, 8, 6);
  tooth.applyMatrix4(orient(down, _hp.clone().addScaledVector(n, 0.006).addScaledVector(down, 0.008).setY(_hp.y + HEAD_Y + down.y * 0.008), new Vector3(0.0105, 0.014, 0.007)));
  b.add(skin(tooth, () => B_HEAD), { color: C.tooth });
  return b.build();
}

interface BrowRest {
  pos: Vector3;
  normal: Vector3;
  up: Vector3;
}

/** Brow positions (head space), left (−) then right (+) as the face sees it. */
function browRests(): BrowRest[] {
  return [-1, 1].map((side) => {
    const az = FACE_AZ + side * (EYE_DELTA + 0.02);
    const pos = headPoint(az, BROW_EL, new Vector3());
    const normal = headNormal(az, BROW_EL, new Vector3());
    const along = new Vector3(-Math.sin(az), 0, Math.cos(az));
    const up = new Vector3().crossVectors(normal, along).normalize();
    if (up.y < 0) up.negate();
    return { pos, normal, up };
  });
}

function buildBrows(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  browRests().forEach((rest, k) => {
    const along = new Vector3().crossVectors(rest.up, rest.normal).normalize();
    const brow = new SphereGeometry(1, 14, 8);
    brow.scale(0.066, 0.021, 0.016);
    // Arch the brow and taper its outer end.
    const pos = brow.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / 0.066;
      pos.setY(i, pos.getY(i) * (1 - 0.35 * Math.max(0, u * (k === 0 ? -1 : 1))) - 0.008 * u * u);
    }
    brow.computeVertexNormals();
    paint(brow, (q, out) => out.set(C.browDark).lerp(_c1.set(C.brow), smoothstep(-0.01, 0.02, q.y) * 0.5));
    const m = new Matrix4().makeBasis(along, rest.up, rest.normal).setPosition(rest.pos.clone().addScaledVector(rest.normal, 0.01).setY(rest.pos.y + HEAD_Y));
    b.add(skin(brow.applyMatrix4(m), () => B_BROW[k]!));
  });
  return b.build();
}

/** Where the tongue sits (head space) and the direction it pokes out. */
const TONGUE_AT = (() => {
  const p = headPoint(FACE_AZ + 0.08, MOUTH_EL + 0.01, new Vector3());
  const n = headNormal(FACE_AZ + 0.08, MOUTH_EL + 0.01, new Vector3());
  return { pos: p.addScaledVector(n, -0.03), dir: n };
})();

function buildTongue(): BufferGeometry {
  const g = new SphereGeometry(1, 12, 8);
  // A rounded, flattened tongue: along +X, wide in Z, thin in Y.
  g.translate(1, 0, 0);
  g.scale(0.045, 0.011, 0.026);
  paint(g, (p, out) => {
    out.set(C.tongue).lerp(_c1.set(C.tongueDeep), Math.exp(-((p.z / 0.006) ** 2)) * 0.5 + (p.y < 0 ? 0.25 : 0));
  });
  const dir = TONGUE_AT.dir.clone().setY(TONGUE_AT.dir.y * 0.4).normalize();
  const side = new Vector3(0, 1, 0).cross(dir).normalize();
  const up = new Vector3().crossVectors(dir, side).normalize();
  const m = new Matrix4().makeBasis(dir, up, side).setPosition(TONGUE_AT.pos.x, TONGUE_AT.pos.y + HEAD_Y, TONGUE_AT.pos.z);
  return skin(g.applyMatrix4(m), () => B_TONGUE);
}

/** The neck: a short stalk from the rosette's heart up into the head. */
function buildNeck(): BufferGeometry {
  const top = HEAD_Y - HEAD_RY * 0.55;
  const g = taperedTube([new Vector3(0, 0.02, 0), new Vector3(0.0, (0.02 + top) / 2, 0), new Vector3(0, top, 0)], (t) => 0.06 + 0.05 * t, 6, 12, (t, out) => {
    out.set(C.headBase).lerp(_c1.set(C.petiole), 1 - t);
  });
  return skin(g, (i) => {
    const y = g.attributes.position!.getY(i);
    const w = smoothstep(0.1, top, y);
    _w[0] = B_NECK;
    _w[1] = 1 - w;
    _w[2] = B_HEAD;
    _w[3] = w;
    _w[4] = B_HEAD;
    _w[5] = 0;
    return _w;
  });
}

/** The cowlick: a young leaf still coiled like a fiddlehead on top of the head. */
function cowlickPoints(): Vector3[] {
  const start = headPoint(FACE_AZ + Math.PI * 0.85, 1.15, new Vector3());
  start.y += HEAD_Y - 0.01;
  // It curls off to one side, so the spiral shows face-on from the front.
  const fwd = new Vector3(-Math.sin(FACE_AZ), 0, Math.cos(FACE_AZ)).multiplyScalar(-1);
  const points: Vector3[] = [];
  let a = 0;
  let b = 0;
  const steps = 22;
  const length = 0.3;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    // Heading turns from "up, a little back" over the top towards the face, tighter and tighter.
    const psi = -0.25 + 5.6 * Math.pow(s, 1.6);
    points.push(start.clone().addScaledVector(fwd, a).add(new Vector3(0, b, 0)));
    a += Math.sin(psi) * (length / steps) * (1 - 0.45 * s);
    b += Math.cos(psi) * (length / steps) * (1 - 0.45 * s);
  }
  return points;
}

function buildHeadDecor(tentacles: PartBuilder, dew: PartBuilder, main: PartBuilder, rng: Random): void {
  const pts = cowlickPoints();
  const curl = taperedTube(pts, (t) => 0.021 * (1 - 0.6 * t) + 0.004, 34, 8, (t, out) => {
    out.set(C.headTop).lerp(_c1.set(C.crimson), smoothstep(0.2, 0.9, t));
  });
  main.add(skin(curl, () => B_HEAD));
  // A few tentacles along the outside of the curl.
  const curve = new CatmullRomCurve3(pts);
  const side = new Vector3(Math.cos(FACE_AZ), 0, Math.sin(FACE_AZ));
  for (let i = 0; i < 6; i++) {
    const t = 0.12 + i * 0.13;
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t);
    const outward = new Vector3().crossVectors(tangent, side).normalize();
    if (outward.dot(p.clone().sub(new Vector3(0, HEAD_Y + 0.25, 0))) < 0) outward.negate();
    for (const s of [-1, 1]) {
      if (i > 3 && s > 0) continue;
      const dir = outward.clone().addScaledVector(side, s * 0.6).normalize();
      addTentacle(tentacles, dew, { base: p.clone().addScaledVector(dir, 0.012), dir, length: 0.035 + 0.012 * (1 - t), drop: 0.017, skin: B_HEAD, phase: rng.next(), order: rng.range(0.1, 1) });
    }
  }
  // A sticky "hairdo": tentacles round the crown and the back of the head, clear of the face.
  let placed = 0;
  for (let attempt = 0; attempt < 400 && placed < 30; attempt++) {
    const az = rng.range(0, Math.PI * 2);
    const el = rng.range(0.38, 1.3);
    const d = fromFace(az);
    const faceDist = Math.hypot(d * Math.cos(el), el - 0.25);
    if (faceDist < 1.05) continue;
    const p = headPoint(az, el, new Vector3());
    const n = headNormal(az, el, new Vector3());
    const dir = n.clone().add(new Vector3(0, 0.45, 0)).addScaledVector(new Vector3(Math.cos(az), 0, Math.sin(az)), 0.2).normalize();
    p.y += HEAD_Y;
    addTentacle(tentacles, dew, { base: p.addScaledVector(n, -0.004), dir, length: rng.range(0.05, 0.07), drop: rng.range(0.018, 0.022), skin: B_HEAD, phase: rng.next(), order: rng.range(0.1, 1) });
    placed++;
  }
}

// --- Flower stalk ---------------------------------------------------------------------

function buildScape(): BufferGeometry {
  const b = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  const segments = 36;
  const radial = 6;
  const stalk = taperedTube(SCAPE_POINTS, (t) => 0.012 - 0.005 * t, segments, radial, (t, out) => {
    out.set(C.scape).lerp(_c1.set(C.scapeTip), smoothstep(0.55, 1, t) * 0.7);
  });
  b.add(
    skin(stalk, (i) => {
      chainWeights(Math.floor(i / radial) / segments, SCAPE_JOINTS, B_SCAPE, _w);
      return _w;
    }),
  );
  const curve = new CatmullRomCurve3([...SCAPE_POINTS], false, "centripetal");
  // Flowers open one by one up the stalk; buds wait in the curled tip.
  const flowers = [
    { t: 0.6, r: 0.068, open: 0.9, face: new Vector3(0.45, 0.55, 0.7) },
    { t: 0.8, r: 0.06, open: 0.75, face: new Vector3(0.75, 0.6, 0.3) },
  ];
  for (const f of flowers) {
    const g = blossomGeometry({ radius: f.r, petals: 5, petal: C.petal, petalTip: C.petalTip, heart: C.heart, sepal: C.sepal, open: f.open, stalk: { length: 0.035, bend: 0.01, color: C.scape } });
    const at = curve.getPointAt(f.t);
    g.applyMatrix4(orient(f.face, at));
    b.add(
      skin(g, () => {
        chainWeights(f.t, SCAPE_JOINTS, B_SCAPE, _w);
        return _w;
      }),
    );
  }
  for (const [t, size] of [
    [0.92, 0.024],
    [1, 0.018],
  ] as const) {
    const bud = new SphereGeometry(size, 10, 7);
    bud.scale(0.8, 1.15, 0.8);
    const at = curve.getPointAt(t);
    paint(bud, (p, out) => {
      out.set(C.sepal).lerp(_c1.set(C.bud), smoothstep(at.y - size * 0.4, at.y + size, p.y + at.y));
    });
    bud.applyMatrix4(orient(new Vector3(0.4, -0.2, 0.3), at));
    b.add(
      skin(bud, () => {
        chainWeights(Math.min(0.999, t), SCAPE_JOINTS, B_SCAPE, _w);
        return _w;
      }),
    );
  }
  return b.build();
}

// --- Materials -------------------------------------------------------------------------

const SHIMMER_HEADER = /* glsl */ `
#ifdef SUNDEW_DEW
attribute vec3 aCorner;
varying vec2 vCorner;
#endif
attribute vec3 aRoot;
attribute vec3 aInfo;
uniform float uTime;
uniform float uLevel;
uniform float uGrow;
uniform float uShimmer;
uniform float uJiggle;
uniform float uSparkle;
#ifdef SUNDEW_DEW
varying float vTwinkle;
#endif
`;

/**
 * Per-part motion before skinning: parts shrink to their root as they dry up
 * (`uLevel` passes their `order`), grow in when planted and wave gently (tips
 * more than roots). Droplets also jiggle like jelly and twinkle.
 */
const SHIMMER_VERTEX = /* glsl */ `
float sdKeep = (1.0 - smoothstep(aInfo.z - 0.08, aInfo.z, uLevel)) * uGrow;
float sdPhase = aInfo.y * 6.2831;
float sdJiggle = sin(uTime * 4.7 + sdPhase) * uJiggle;
transformed = aRoot + (transformed - aRoot) * sdKeep;
transformed += vec3(sin(uTime * 2.3 + sdPhase), 0.6 * sin(uTime * 1.7 + sdPhase * 1.7), cos(uTime * 1.9 + sdPhase * 1.3)) * (uShimmer * aInfo.x);
#ifdef SUNDEW_DEW
vTwinkle = (pow(max(0.0, sin(uTime * 1.35 + sdPhase * 7.0)), 40.0) + uSparkle) * step(0.001, sdKeep);
vCorner = aCorner.xy;
#endif
`;

/** Droplets: the quad opens up around its (skinned) centre, facing the camera. */
const DEW_PROJECT = /* glsl */ `
vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
float sdRadius = aCorner.z * sdKeep * length( modelViewMatrix[ 0 ].xyz );
mvPosition.xy += aCorner.xy * vec2( 1.0 + sdJiggle, 1.0 - 0.9 * sdJiggle ) * sdRadius;
// The quad is the bead's front surface: anything inside the drop (its gland) stays behind it.
mvPosition.z += sdRadius * 0.85;
gl_Position = projectionMatrix * mvPosition;
`;

/** Turns the quad into a round bead: a sphere normal from the corner coordinates, a soft edge. */
const DEW_NORMAL = /* glsl */ `
float sdR2 = dot( vCorner, vCorner );
if ( sdR2 > 1.0 ) discard;
normal = normalize( vec3( vCorner, sqrt( 1.0 - sdR2 ) ) );
float sdEdge = 1.0 - smoothstep( 1.0 - 2.0 * fwidth( sdR2 ), 1.0, sdR2 );
`;

/** Glassy droplet look on top of Phong: a crisp sparkle, a soft caustic, a bright edge. */
const DEW_FRAGMENT = /* glsl */ `
{
  vec3 nV = normalize(normal);
  vec3 vV = normalize(vViewPosition);
  float facing = saturate(dot(nV, vV));
  float fres = pow(1.0 - facing, 2.2);
  float spot = pow(saturate(dot(nV, normalize(vec3(-0.45, 0.62, 0.64)))), 30.0);
  float caustic = pow(saturate(dot(nV, normalize(vec3(0.32, -0.5, 0.8)))), 7.0);
  outgoingLight += vec3(1.0) * spot * (1.6 + 3.0 * vTwinkle) + uDewTint * caustic * 0.45 + uDewTint * fres * 0.5 + vec3(1.0, 0.95, 0.97) * vTwinkle * 0.6;
  diffuseColor.a = saturate(diffuseColor.a * (0.5 + 0.5 * fres) + fres * 0.5 + spot * 0.9 + vTwinkle * 0.4) * sdEdge;
#ifdef SUNDEW_GLOB
  // The loaded glob gets an inked rim so it reads at lawn distance.
  float ink = smoothstep(0.74, 0.84, sdR2);
  outgoingLight = mix(outgoingLight, uDewTint * 0.32, ink);
  diffuseColor.a = mix(diffuseColor.a, sdEdge, ink);
#endif
}
`;

interface ShimmerUniforms {
  uTime: { value: number };
  uLevel: { value: number };
  uGrow: { value: number };
  uShimmer: { value: number };
  uJiggle: { value: number };
  uSparkle: { value: number };
}

const shimmerUniforms = (): ShimmerUniforms => ({
  uTime: { value: 0 },
  uLevel: { value: 0 },
  uGrow: { value: 1 },
  uShimmer: { value: 0 },
  uJiggle: { value: 0 },
  uSparkle: { value: 0 },
});

type DewMaterial = MeshPhongMaterial & { readonly shimmer: ShimmerUniforms };
type TentacleMaterial = MeshToonMaterial & { readonly shimmer: ShimmerUniforms };

/** Clear, glossy mucilage: one translucent material for every droplet on the plant. */
function dewMaterial(glob = false): DewMaterial {
  const material = new MeshPhongMaterial({
    color: glob ? C.goo : C.dew,
    specular: 0xffffff,
    shininess: 90,
    emissive: C.dewGlow,
    transparent: true,
    opacity: glob ? 0.82 : 0.42,
    depthWrite: false,
  });
  material.defines = glob ? { SUNDEW_DEW: "", SUNDEW_GLOB: "" } : { SUNDEW_DEW: "" };
  const shimmer = shimmerUniforms();
  const tint = { value: new Color(glob ? C.gooTint : C.dewTint) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shimmer, { uDewTint: tint });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${SHIMMER_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${SHIMMER_VERTEX}`)
      .replace("#include <project_vertex>", DEW_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uDewTint;\nvarying float vTwinkle;\nvarying vec2 vCorner;")
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\n${DEW_NORMAL}`)
      .replace("#include <opaque_fragment>", `${DEW_FRAGMENT}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => (glob ? "sundew-glob-v1" : "sundew-dew-v2");
  return Object.assign(material, { shimmer });
}

/** Cartoon tentacles that wave, grow in and go bald (per plant: each dries on its own). */
function tentacleMaterial(): TentacleMaterial {
  const material = cartoon({ vertexColors: true, rim: 0.28 });
  const shimmer = shimmerUniforms();
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    Object.assign(shader.uniforms, shimmer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${SHIMMER_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${SHIMMER_VERTEX}`);
  };
  material.customProgramCacheKey = () => "cartoon-v1|none|sundew-tentacles-v2";
  return Object.assign(material, { shimmer });
}

const PLANT_MATERIAL = () => cartoon({ vertexColors: true, rim: 0.26 });

// --- Shared assets ----------------------------------------------------------------------

interface SharedAssets {
  soil: BufferGeometry;
  main: BufferGeometry;
  tentacles: BufferGeometry;
  dew: BufferGeometry;
  glob: BufferGeometry;
  globMaterial: DewMaterial;
  /** Dry-up order of every droplet (for the remaining-dew readout). */
  orders: Float32Array;
  eyes: CartoonEyes;
  materials: { soil: MeshToonMaterial; plant: MeshToonMaterial };
}

let shared: SharedAssets | null = null;

function eyeCenters(): Vector3[] {
  const centers = [-1, 1].map((side) => {
    const az = FACE_AZ + side * EYE_DELTA;
    const p = headPoint(az, EYE_EL, new Vector3());
    const n = headNormal(az, EYE_EL, new Vector3());
    return p.addScaledVector(n, -EYE_R * 0.38).applyAxisAngle(new Vector3(0, 1, 0), FACE_AZ);
  });
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  centers.forEach((c) => c.set(x, y, c.z));
  return centers;
}

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = { soil: cartoon({ vertexColors: true, rim: 0.1 }), plant: PLANT_MATERIAL() };
  const eyes = new CartoonEyes({ centers: eyeCenters(), radius: EYE_R, faceAngle: EYE_FACE_ANGLE, lid: C.lid, lash: C.lash, iris: C.iris }, materials.plant);

  const rng = new Random(4242);
  const main = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });
  const tentacles = new PartBuilder({ keep: ["skinIndex", "skinWeight", "aRoot", "aInfo"] });
  const dew = new PartBuilder({ keep: ["skinIndex", "skinWeight", "aRoot", "aInfo", "aCorner"] });

  LEAVES.forEach((def, i) => {
    main.add(buildLeaf(def, i));
    for (const tn of leafTentacles(def, i, rng)) addTentacle(tentacles, dew, tn);
  });
  main.add(buildNeck());
  main.add(buildHeadBody());
  const sclera = eyes.scleraGeometry.clone().applyMatrix4(new Matrix4().makeTranslation(0, HEAD_Y, 0).multiply(new Matrix4().makeRotationY(-FACE_AZ)));
  main.add(skin(sclera, () => B_HEAD));
  main.add(buildMouth());
  main.add(buildBrows());
  main.add(buildTongue());
  main.add(buildScape());
  buildHeadDecor(tentacles, dew, main, rng);

  const dewGeometry = dew.build();
  const info = dewGeometry.attributes.aInfo!;
  // One order per droplet: every droplet's vertices share it, so sample the first vertex of each.
  const perDrop = DROP_VERTICES;
  const orders = new Float32Array(info.count / perDrop);
  for (let k = 0; k < orders.length; k++) orders[k] = info.getZ(k * perDrop);

  const glob = shimmerAttributes(dropQuad(new Vector3(), 1), new Vector3(), () => 0, 0.37, 2);

  shared = {
    soil: soilMoundGeometry({ seed: 29, radius: 0.46 }),
    main: main.build(),
    tentacles: tentacles.build(),
    dew: dewGeometry,
    glob,
    globMaterial: dewMaterial(true),
    orders,
    eyes,
    materials,
  };
  return shared;
}

// --- Model ------------------------------------------------------------------------------

/** Glances, in model space: the player, the lane, a sideways peek along the row, the sky. */
const LOOKS: readonly Vector3[] = [
  new Vector3(0.2, 0.55, 1),
  new Vector3(1, 0.05, 0.1),
  new Vector3(1, 0.05, 0.1),
  new Vector3(-0.3, 0.2, 1),
  new Vector3(0.5, 0.9, 0.4),
];

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.6, happy: 0.36, focused: 0.48, surprised: 1, hurt: 0.08 };
/** Roughly where the eyes are in model space (for gazing at a threat). */
const EYES_AT = new Vector3(Math.cos(FACE_AZ) * 0.16, HEAD_Y + 0.04, Math.sin(FACE_AZ) * 0.16);
const Y_AXIS = new Vector3(0, 1, 0);
/** Tips the face up: about the horizontal axis across the face. */
const HEAD_TILT_Q = new Quaternion().setFromAxisAngle(new Vector3(-Math.sin(FACE_AZ), 0, Math.cos(FACE_AZ)), HEAD_TILT);
const HEAD_UNTILT_Q = HEAD_TILT_Q.clone().invert();
const _look = new Vector3();
const _q = new Quaternion();
const _lean = new Vector3();
const _axis = new Vector3();
const _e = new Matrix4();

interface LeafRig {
  def: LeafDef;
  root: Bone;
  joints: Bone[];
  rest: Quaternion;
  lean: number;
  arch: number;
  phase: number;
}

/** A plant's tongue move: lick its lips, blow a raspberry. */
type TongueMove = { kind: "lick" | "raspberry"; time: number } | null;

export class StickyDewModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly leaves: SkinnedMesh;
  private readonly tentacles: SkinnedMesh;
  private readonly dewMesh: SkinnedMesh;
  private readonly glob: Mesh;
  private readonly skeleton: Skeleton;
  private readonly bones: Bone[];
  private readonly leafRigs: LeafRig[] = [];
  private readonly eyes: CartoonEyes;
  private readonly eyeFrame = new Group();
  private readonly browRest: BrowRest[];
  private readonly tentacleMat: TentacleMaterial;
  private readonly dewMat: DewMaterial;
  private readonly orders: Float32Array;
  private own: MeshToonMaterial | null = null;
  private nextLook = 1.5;
  private eyesAwake = true;
  private hurtFlash = 0;
  private alertAmount = 0;
  private headYaw = 0;
  private sinceRelease = -1;
  private tongue: TongueMove = null;
  private nextLick = 4 + Math.random() * 4;
  private dryLevel = 0;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.attackWindup = 0.38;
    this.deathDuration = 1.6;
    const a = assets();
    this.root.name = "sticky-dew";
    this.orders = a.orders;

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    // --- The rig: neck → head (brows, tongue), the flower stalk, and a chain per leaf.
    const bones: Bone[] = new Array(BONE_COUNT);
    const neck = (bones[B_NECK] = new Bone());
    neck.position.set(0, NECK_Y, 0);
    const head = (bones[B_HEAD] = new Bone());
    head.position.set(0, HEAD_Y - NECK_Y, 0);
    neck.add(head);
    this.browRest = browRests();
    this.browRest.forEach((rest, k) => {
      const brow = (bones[B_BROW[k]!] = new Bone());
      brow.position.copy(rest.pos);
      head.add(brow);
    });
    const tongue = (bones[B_TONGUE] = new Bone());
    tongue.position.copy(TONGUE_AT.pos);
    head.add(tongue);
    const scapeCurve = new CatmullRomCurve3([...SCAPE_POINTS], false, "centripetal");
    let previous = new Vector3();
    SCAPE_JOINTS.forEach((t, k) => {
      const bone = (bones[B_SCAPE + k] = new Bone());
      const p = scapeCurve.getPointAt(t);
      bone.position.copy(k === 0 ? p : p.clone().sub(previous));
      previous = p;
      if (k > 0) bones[B_SCAPE + k - 1]!.add(bone);
    });
    const rng = new Random(1000 + (variant % 3) * 77);
    LEAVES.forEach((def, i) => {
      const f = leafFrame(def);
      const joints: Bone[] = [];
      for (let k = 0; k < J; k++) {
        const bone = (bones[leafBone(i, k)] = new Bone());
        if (k === 0) {
          bone.position.copy(f.base);
          bone.quaternion.copy(f.q);
        } else {
          bone.position.set(0, (JOINTS[k]! - JOINTS[k - 1]!) * def.length, 0);
          joints[k - 1]!.add(bone);
        }
        joints.push(bone);
      }
      const role = def.role;
      const fixed = role === "throw" || role === "hand";
      this.leafRigs.push({
        def,
        root: joints[0]!,
        joints,
        rest: f.q.clone(),
        lean: fixed ? 0 : rng.range(-0.08, 0.08),
        arch: fixed ? 0 : rng.range(-0.15, 0.15),
        phase: rng.range(0, Math.PI * 2),
      });
    });
    bones.forEach((b, i) => (b.name = i === B_HEAD ? "head" : i === B_NECK ? "neck" : `bone-${i}`));
    this.bones = bones;

    this.leaves = new SkinnedMesh(a.main, a.materials.plant);
    this.leaves.name = "leaves";
    this.leaves.castShadow = true;
    this.leaves.receiveShadow = true;
    this.leaves.add(neck, bones[B_SCAPE]!, ...this.leafRigs.map((r) => r.root));
    this.leaves.updateMatrixWorld(true);
    this.skeleton = new Skeleton(bones);
    this.leaves.bind(this.skeleton);

    this.tentacleMat = tentacleMaterial();
    this.tentacles = new SkinnedMesh(a.tentacles, this.tentacleMat);
    this.tentacles.name = "tentacles";
    this.tentacles.bind(this.skeleton, this.leaves.bindMatrix);

    this.dewMat = dewMaterial();
    this.dewMesh = new SkinnedMesh(a.dew, this.dewMat);
    this.dewMesh.name = "dew";
    this.dewMesh.renderOrder = 2;
    this.dewMesh.bind(this.skeleton, this.leaves.bindMatrix);
    // Bones bend the leaves every frame; skip culling rather than track bounds.
    for (const mesh of [this.leaves, this.tentacles, this.dewMesh]) mesh.frustumCulled = false;

    // The loaded glob and the muzzle ride on the throwing leaf's tip.
    const tip = this.leafRigs[THROW]!.joints[J - 1]!;
    this.glob = new Mesh(a.glob, a.globMaterial);
    this.glob.name = "glob";
    this.glob.position.set(0, 0.035, 0.045);
    this.glob.visible = false;
    this.glob.renderOrder = 2;
    const muzzle = new Object3D();
    muzzle.name = "muzzle";
    muzzle.position.copy(this.glob.position);
    this.muzzleMarker = muzzle;
    tip.add(this.glob, muzzle);

    // Eyes: an eye frame on the head, turned to face FACE_AZ.
    this.eyes = CartoonEyes.from(a.eyes, a.materials.plant);
    this.eyeFrame.name = "eyes";
    this.eyeFrame.rotation.y = -FACE_AZ;
    this.eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);
    head.add(this.eyeFrame);

    this.content.add(this.soil, this.leaves, this.tentacles, this.dewMesh);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  override playPlanting(): void {
    super.playPlanting();
    // Still asleep in the bud: eyes shut until the leaves have unrolled.
    this.eyesAwake = false;
    this.eyes.autoBlink = false;
    this.eyes.baseOpenness = 0;
    this.eyes.settle();
  }

  lookAt(direction: Vector3): void {
    // Model space → head (undo its yaw and tilt) → the eye frame.
    this.eyes.lookAt(_look.copy(direction).applyAxisAngle(Y_AXIS, -this.headYaw).applyQuaternion(HEAD_UNTILT_Q).applyAxisAngle(Y_AXIS, FACE_AZ));
  }

  /** Fraction of the dew drops still beading on the leaves (1 fresh, 0 all dried up). */
  get dew(): number {
    let left = 0;
    for (const order of this.orders) if (order > this.dryLevel) left++;
    return left / this.orders.length;
  }

  override getMuzzle(position: Vector3, direction: Vector3): boolean {
    if (!super.getMuzzle(position, direction)) return false;
    // The tip curls and flicks about, but the glob always heads down the lane.
    direction.set(1, 0.08, 0).transformDirection(this.root.matrixWorld);
    return true;
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterial();
  }

  protected override onPoke(): void {
    this.eyes.blink();
    this.lookAt(LOOKS[0]!);
    this.nextLook = 1.8;
    // Blows a cheeky raspberry.
    this.tongue = { kind: "raspberry", time: 0 };
  }

  protected override onAlert(): void {
    // Ooh, a customer: a sly double blink and a lick of the lips.
    this.eyes.blink(true);
    this.tongue = { kind: "lick", time: 0 };
    this.nextLick = 3 + Math.random() * 3;
  }

  protected override onRelease(): void {
    this.sinceRelease = 0;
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
    this.sinceRelease = -1;
  }

  protected override onSettle(): void {
    this.eyes.settle();
  }

  private ownMaterial(): void {
    if (this.own) return;
    const shared = assets().materials.plant;
    const own = PLANT_MATERIAL();
    this.content.traverse((node) => {
      const mesh = node as Mesh;
      if (mesh.isMesh && mesh.material === shared) mesh.material = own;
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

    // Defeat: a shocked shudder, then it curls up into a fist, shrivels and sinks into the soil.
    const shock = d > 0 ? 1 - window01(d, 0.08, 0.22) : 0;
    const collapse = easeInOutSine(window01(d, 0.12, 0.5));
    const sink = Math.pow(window01(d, 0.55, 0.45), 2);
    const shudder = d > 0 ? Math.sin(t * 52) * 0.05 * shock : 0;
    const wilt = Math.max(f.wilt, collapse);

    // Planting: the soil heaps up, the bud pops out, the leaves uncoil like fiddleheads, then the dew beads up and glints.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const headT = growing ? easeOutBack(window01(g, 0.08, 0.4), 2.2) : 1;
    const tentT = growing ? easeOutCubic(window01(g, 0.75, 0.45)) : 1;
    const dewT = growing ? easeOutBack(window01(g, 1.18, 0.3), 2.6) : 1;
    const sparkle = growing ? Math.exp(-(((g - 1.5) / 0.12) ** 2)) : 0;
    if (growing && g >= 1.62 && g - dt < 1.62) this.tongue = { kind: "lick", time: 0 };
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));

    const awake = (!growing || g > 1.3) && d < 0.5;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && d === 0;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[0]!);
        this.nextLook = 1.8;
      }
    }

    // Alert: eases in and out so the leaves lift smoothly.
    const alertTarget = f.alert ? 1 : 0;
    this.alertAmount = dt > 0 ? damp(this.alertAmount, alertTarget, 4, dt) : alertTarget;
    const alert = this.alertAmount * (1 - collapse);

    // The throw: rear back while the glob beads up (first ~60%), snap forward to let go, then follow through.
    let swing = 0;
    let globSize = 0;
    if (f.charge > 0) {
      const tw = (Math.asin(Math.min(1, f.charge)) * 2) / Math.PI;
      swing = tw < 0.6 ? easeInOutSine(tw / 0.6) : 1 - 2 * Math.pow((tw - 0.6) / 0.4, 1.6);
      globSize = smoothstep(0.02, 0.6, tw);
      this.sinceRelease = -1;
    } else if (this.sinceRelease >= 0) {
      const a = this.sinceRelease;
      swing = -Math.exp(-a * 5.5) * Math.cos(a * 11);
      if (dt > 0) this.sinceRelease += dt;
      if (this.sinceRelease > 1.4) this.sinceRelease = -1;
    }
    const aiming = f.charge > 0 ? 1 : 0;

    // Leaves.
    const flinch = Math.max(-0.5, f.flinch);
    const droop = f.wilt;
    const dryCurl = smoothstep(0.35, 1, f.wilt);
    for (const rig of this.leafRigs) {
      const def = rig.def;
      // Each leaf pops out as a tight fiddlehead, then unrolls (one after another).
      const unfurl = growing ? easeInOutSine(window01(g, 0.42 + 0.055 * def.unfurl, 0.62)) : 1;
      const sizeT = growing ? easeOutBack(window01(g, 0.14 + 0.03 * def.unfurl, 0.3), 1.8) * (0.55 + 0.45 * unfurl) : 1;
      const ph = rig.phase;
      const breeze = Math.sin(t * 1.05 + ph) * m;
      let lean = def.lean + rig.lean + 0.32 * droop + flinch * 0.12 - 0.22 * alert - 0.45 * collapse;
      let arch = def.arch + rig.arch + 0.07 * breeze + 0.85 * droop - 0.35 * alert - 0.5 * collapse;
      let curl = def.curl + 0.12 * Math.sin(t * 0.7 + ph * 2) * m + 1.5 * dryCurl + 0.9 * flinch + 0.25 * alert;
      let coil = COIL_MAX * (1 - unfurl) + COIL_MAX * 0.75 * collapse;
      let side = Math.sin(t * 0.83 + ph * 1.7) * 0.05 * m + f.wobble * 0.12 + shudder;
      if (def.role === "throw") {
        lean -= 0.12 * alert;
        // Cocked: reared right back over the shoulder, the glob beading up on the tip. Flung: whipped out over the lane.
        const pose = swing > 0 ? THROW_COCKED : THROW_FLUNG;
        const k = Math.abs(swing);
        lean += (pose.lean - lean) * k;
        arch += (pose.arch - arch) * k;
        curl += (pose.curl - curl) * k;
      } else if (def.role === "hand") {
        // A beckoning finger: it drums and curls, faster when a zombie is near ("come here...").
        const rate = 1.6 + 2.6 * alert;
        const beckon = smoothstep(0.1, 1, Math.sin(t * rate + ph)) * (0.25 + 0.55 * alert) * Math.max(m, alert);
        curl += 0.9 * beckon - 0.2 * aiming;
        lean -= 0.1 * alert;
      } else if (def.role === "front") {
        // Front leaves reach towards the lane when something is coming.
        lean += 0.1 * alert;
        curl += 0.35 * alert;
      }
      // During the shot every leaf leans in a touch, then shudders with the release.
      const kick = f.recoil * 0.15;
      arch += def.role === "throw" ? 0 : kick;
      coil = Math.max(0, coil);
      const s = Math.max(1e-3, sizeT * (1 - 0.3 * collapse));
      rig.root.quaternion.copy(rig.rest).multiply(_q.setFromAxisAngle(_axis.set(1, 0, 0), -lean));
      rig.root.quaternion.multiply(_q.setFromAxisAngle(_axis.set(0, 0, 1), side));
      rig.root.scale.setScalar(s);
      for (let k = 1; k < J; k++) {
        const bend = -arch * ARCH_W[k]! + curl * CURL_W[k]! + coil * COIL_W[k]!;
        rig.joints[k]!.rotation.set(bend, 0, side * 0.25 * ARCH_W[k]! * J);
      }
    }

    // Flower stalk: a slow nod.
    const scape = this.bones;
    for (let k = 1; k < SCAPE_JOINTS.length; k++) {
      const bone = scape[B_SCAPE + k]!;
      bone.rotation.set(Math.sin(t * 0.9 + k) * 0.04 * m + 0.25 * droop * k * 0.4 + 0.4 * collapse, 0, Math.sin(t * 1.2 + k * 0.7) * 0.05 * m - 0.2 * droop - 0.3 * collapse);
    }
    scape[B_SCAPE]!.scale.setScalar(Math.max(1e-3, growing ? easeOutBack(window01(g, 0.85, 0.6), 1.5) : 1 - 0.4 * collapse));

    // Neck: a lean as a vector in the ground plane: forward (+X) when alert, back on recoil and flinch, the face drooping when wilted.
    const face = _axis.set(Math.cos(FACE_AZ), 0, Math.sin(FACE_AZ));
    _lean.set(0, 0, 0);
    _lean.x += 0.1 * alert - 0.22 * f.recoil - 0.2 * flinch + (swing > 0 ? -0.12 * swing : 0.1 * -swing);
    _lean.z += f.wobble * 0.14 + Math.sin(t * 0.9) * 0.025 * m;
    _lean.addScaledVector(face, 0.22 * droop + 0.35 * collapse);
    _lean.x += Math.sin(t * 0.7) * 0.02 * m + shudder;
    const leanAngle = _lean.length();
    const neck = this.bones[B_NECK]!;
    if (leanAngle > 1e-6) neck.quaternion.setFromAxisAngle(_look.crossVectors(Y_AXIS, _lean).normalize(), leanAngle);
    else neck.quaternion.identity();
    neck.scale.setScalar(Math.max(1e-3, headT * (1 - 0.35 * collapse)));

    // Head: turns a little towards the lane when tracking, breathes, squashes.
    const threat = this.threat;
    // Yaw turns the face (at FACE_AZ) part of the way towards the threat's azimuth.
    const yawTarget = threat && d === 0 ? Math.max(-0.15, Math.min(0.26, 0.3 * (FACE_AZ - Math.atan2(threat.z - EYES_AT.z, threat.x - EYES_AT.x)))) : 0;
    this.headYaw = dt > 0 ? damp(this.headYaw, alert > 0.01 ? yawTarget * alert : 0, 5, dt) : alert > 0.5 ? yawTarget : 0;
    const head = this.bones[B_HEAD]!;
    head.quaternion.setFromAxisAngle(Y_AXIS, this.headYaw + Math.sin(t * 0.5) * 0.04 * m).multiply(HEAD_TILT_Q);
    const breath = Math.sin(t * (2 - 0.6 * f.wilt)) * m * (1 - 0.5 * f.wilt);
    const sq = f.squash * 0.08 + 0.05 * flinch;
    const shrivel = 1 - 0.12 * f.wilt;
    head.scale.set(shrivel * (1 + 0.015 * breath + sq * 0.7), shrivel * (1 - 0.012 * breath - sq), shrivel * (1 + 0.015 * breath + sq * 0.7));

    // Brows: a sly, lopsided set; scheming when alert or aiming; worried when hurt.
    const hurtish = f.mood === "hurt" ? 1 : 0;
    const scheme = Math.max(alert, aiming);
    this.browRest.forEach((rest, k) => {
      const side = k === 0 ? -1 : 1;
      const bone = this.bones[B_BROW[k]!]!;
      // Rest: one brow cocked up, the other low and level.
      let raise = side > 0 ? 0.018 : -0.006;
      let tilt = side > 0 ? 0.3 : -0.22;
      raise += -0.012 * scheme + 0.01 * hurtish + 0.016 * shock + (f.mood === "happy" ? 0.006 : 0);
      // Scheming: inner ends down (a V); worried: inner ends up.
      tilt += side * (-0.32 * scheme + 0.35 * hurtish) + (side > 0 ? -0.18 * scheme : 0);
      tilt -= side * 0.2 * f.wilt;
      bone.position.copy(rest.pos).addScaledVector(rest.up, raise);
      bone.quaternion.setFromAxisAngle(rest.normal, tilt);
      bone.scale.setScalar(awake || d === 0 ? 1 : 0.7);
    });

    // Tongue: licks, raspberries, and the tip of the tongue poking out in concentration while aiming.
    this.updateTongue(f, alert, aiming, swing, d);

    // Glob: beads up on the throwing leaf's tip during the wind-up.
    this.glob.visible = globSize > 0.001 && d === 0;
    const wob = 1 + 0.06 * Math.sin(t * 23) * globSize;
    const r = 0.075 * Math.max(1e-3, globSize);
    this.glob.scale.set(r * wob, (r / wob) * 1.05, r * wob);

    // Sinking away at the end of the defeat animation.
    this.content.position.y = -0.5 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.6 * sink));

    // Dew and tentacles: they dry up drop by drop as the plant is eaten.
    this.dryLevel = Math.max(clamp01(f.wilt * 1.08), collapse);
    const bald = Math.max(smoothstep(0.42, 1.0, f.wilt), smoothstep(0.2, 0.7, collapse));
    const dewU = this.dewMat.shimmer;
    dewU.uTime.value = t;
    dewU.uLevel.value = this.dryLevel;
    dewU.uGrow.value = Math.max(1e-3, dewT);
    dewU.uShimmer.value = 0.0035 * (m + 0.6 * alert) * (1 - f.wilt);
    dewU.uJiggle.value = (0.05 * m + 0.25 * Math.min(1, Math.abs(f.flinch)) + 0.2 * Math.min(1, Math.abs(f.recoil)) + 0.08 * aiming) * (1 - 0.5 * f.wilt);
    dewU.uSparkle.value = sparkle * 1.5;
    const tenU = this.tentacleMat.shimmer;
    tenU.uTime.value = t;
    tenU.uLevel.value = bald;
    tenU.uGrow.value = Math.max(1e-3, tentT);
    tenU.uShimmer.value = dewU.uShimmer.value;
    tenU.uJiggle.value = 0;
    this.tentacleMat.color.copy(WHITE).lerp(TENTACLE_WILT, wilt);

    // Colour: fades towards dry tan-brown as it wilts, with a pale flash when bitten.
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 6);
    if (this.own) {
      this.own.color.copy(WHITE).lerp(WILT_TINT, wilt);
      const flash = this.hurtFlash * this.hurtFlash * 0.3;
      this.own.emissive.copy(WILT_GLOW).multiplyScalar(wilt * 1.4).add(_flash.setRGB(flash, flash * 0.85, flash * 0.8));
    }

    // Eyes: sly half-lids at rest, narrowed when aiming, squeezed shut when hurt, tired when wilting.
    const tired = 1 - 0.4 * f.wilt;
    const deathLids = d > 0 ? (1 - collapse) * (1 + shock * 0.3) : 1;
    let openness = MOOD_OPENNESS[f.mood] * (f.mood === "surprised" ? 1 : tired);
    if (aiming && f.mood !== "hurt") openness = Math.min(openness, 0.44);
    this.eyes.baseOpenness = awake ? Math.min(1, openness * deathLids) : 0;
    if (awake && threat && d === 0) {
      this.lookAt(_look.copy(threat).sub(EYES_AT));
      this.nextLook = 0.8;
    } else if (awake && m > 0 && d === 0) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        const look = LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
        // A wilting plant keeps its eyes down.
        this.lookAt(_look.copy(look).add(new Vector3(0, -0.7 * f.wilt, 0)));
        this.nextLook = 2 + Math.random() * 3.2;
        // Now and then, a smug little squint after a glance.
        if (Math.random() < 0.25 && f.mood === "idle") this.setMood("happy", 0.9);
      }
    }
    this.eyes.update(dt, Math.max(m, threat ? 1 : 0));
  }

  private updateTongue(f: PlantFrame, alert: number, aiming: number, swing: number, d: number): void {
    const bone = this.bones[B_TONGUE]!;
    let out = 0;
    let sweep = 0;
    let tilt = 0;
    const move = this.tongue;
    if (move) {
      if (f.dt > 0) move.time += f.dt;
      const u = move.time;
      if (move.kind === "lick") {
        const k = u / 0.95;
        out = smoothstep(0, 0.16, k) * (1 - smoothstep(0.82, 1, k));
        sweep = -0.75 + 1.5 * easeInOutSine(window01(k, 0.12, 0.7));
        tilt = 0.75;
        if (k >= 1) this.tongue = null;
      } else {
        const k = u / 0.75;
        out = smoothstep(0, 0.12, k) * (1 - smoothstep(0.78, 1, k)) * 1.15;
        sweep = Math.sin(u * 32) * 0.18;
        tilt = -0.15;
        if (k >= 1) this.tongue = null;
      }
    } else if (aiming) {
      // The tip of the tongue pokes out of the corner while it lines up the shot.
      out = 0.55 * smoothstep(0, 0.4, swing + 0.2);
      sweep = 0.75;
      tilt = 0.25;
    } else if (alert > 0.6 && d === 0 && f.motion > 0) {
      this.nextLick -= f.dt;
      if (this.nextLick <= 0) {
        this.tongue = { kind: "lick", time: 0 };
        this.nextLick = 3.5 + Math.random() * 4;
      }
    }
    if (d > 0) out = 0;
    bone.scale.setScalar(Math.max(1e-3, out));
    // Sweep about the head's up axis, curl the tip up towards the top lip.
    const side = _e.makeRotationY(sweep);
    bone.quaternion.setFromRotationMatrix(side);
    _q.setFromAxisAngle(new Vector3(-Math.sin(FACE_AZ), 0, Math.cos(FACE_AZ)), -tilt);
    bone.quaternion.premultiply(_q);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.tentacleMat.dispose();
    this.dewMat.dispose();
    this.own?.dispose();
  }
}

/** Model-space bounds for picking (the rosette and its head, and the flower stalk). */
const HIT_VOLUMES = [new Box3(new Vector3(-0.62, 0, -0.62), new Vector3(0.68, 0.9, 0.62)), new Box3(new Vector3(-0.22, 0.8, -0.2), new Vector3(0.14, 1.2, 0.08))];

export const STICKY_DEW: PlantSpecies = {
  id: "sticky-dew",
  name: "Sticky Dew",
  blurb: "A sly little sundew with sticky fingers: it flicks gooey globs that glue zombies to the spot.",
  createModel: () => new StickyDewModel(),
  fieldScale: 1.35,
  combat: {
    maxHealth: 100,
    front: 0.74,
    attack: {
      damage: 8,
      interval: 1.7,
      projectileSpeed: 9,
      projectile: "dew",
      slow: { speed: 0.5, biteInterval: 1.6, duration: 4 },
    },
  },
  seed: { cost: 125, cooldown: 7 },
  hitVolumes: HIT_VOLUMES,
  portrait: {
    camera: new Vector3(1.55, 1.25, 2.6),
    target: new Vector3(0.02, 0.52, 0.04),
    fov: 32,
  },
};
