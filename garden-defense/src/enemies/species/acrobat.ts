import {
  BoxGeometry,
  BufferAttribute,
  Box3,
  type Bone,
  type BufferGeometry,
  CatmullRomCurve3,
  Color,
  type ColorRepresentation,
  ConeGeometry,
  type Curve,
  Euler,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type RigTemplate, RigBuilder, instantiateRig } from "../../characters/RigBuilder.ts";
import { SpringJoint } from "../../characters/SpringJoint.ts";
import { blobGeometry, paintGradient } from "../../geometry/organic.ts";
import { type PartOptions, PartBuilder } from "../../geometry/PartBuilder.ts";
import { onEllipsoid, paintBy, placeAlong, taperedCapsule } from "../../geometry/primitives.ts";
import { cartoon } from "../../render/materials.ts";
import { clamp01, easeInOutSine, window01 } from "../../utils/easing.ts";
import { damp } from "../../utils/math.ts";
import { fbm3, smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { type EnemyFrame, EnemyModelBase } from "../EnemyModelBase.ts";
import type { EnemySpecies } from "../types.ts";

/**
 * THE ACROBAT: a lanky, wiry circus zombie who still thinks the lawn is the
 * big top. A faded red-and-yellow striped unitard (darned on one thigh), a
 * royal-blue cummerbund spangled with gold stars and knotted at the hip, blue
 * wrist bands, a little red fez with a swinging tassel, slicked-back pomaded
 * hair with a kiss curl, a grand waxed handlebar moustache curled at both
 * ends, a gold tooth in a huge showman grin, and enormous blue curly-toed
 * shoes with red pompoms that boing on every step.
 *
 * He struts like he is making his entrance (chest out, knees high, arms
 * swinging wide) and now and then bows to the crowd, twirls his moustache,
 * feints a cartwheel (and thinks better of it) or juggles an imaginary ball.
 * He eats with a flourish: "ta-da!", a dive, a chomp, a twirl.
 *
 * His act: at the first plant in his way he presents himself ("hup!"),
 * crouches, springs, tucks into a somersault, opens into a split leap at the
 * top... looks down, and belly-flops on the far side. He lies there seeing
 * stars, pushes himself up onto his knees, hops up onto his feet, wobbles,
 * dusts off his unitard, twirls his moustache and walks on as if he meant it.
 * Once is enough. (While he sprawls and scrambles up, a cheap ground check on
 * his head, hands, knees and shoes keeps them out of the lawn.)
 *
 * Damage shows on him: the fez flies off, the moustache curls droop and the
 * left half comes unstuck and dangles, the unitard tears (scraps flutter
 * away), and a pompom pops off so that the toe slowly uncurls. Defeat: one
 * last deep bow, then he topples flat on his back with his legs in the air
 * and stars circling, and sinks away. No gore, ever.
 *
 * One skinned mesh (one draw call); springs drive the moustache, tassel,
 * kiss curl, sash tails and the curly toes.
 */

const C = {
  skin: 0x9fb58f,
  skinLight: 0xbfd0ae,
  skinDark: 0x7f9673,
  skinDeep: 0x627a5a,
  blush: 0xc28f9e,
  noseTip: 0xc58c99,
  lip: 0x6d5868,
  mouth: 0x2c1423,
  tongue: 0xc8667c,
  teeth: 0xf8f1d8,
  eye: 0xf6f2d2,
  eyeShade: 0xcfc8a2,
  iris: 0x2f8de0,
  pupil: 0x120f18,
  lid: 0x86997b,
  lidDark: 0x6c7f66,
  bags: 0x8f88a8,
  brow: 0x17131c,
  hair: 0x1b1824,
  hairMid: 0x2f2b40,
  hairShine: 0xb6b0de,
  stache: 0x1a1620,
  stacheShine: 0x9a92c4,
  red: 0xe23a30,
  redDark: 0xa82620,
  yellow: 0xf8cb46,
  yellowDark: 0xd99c22,
  faded: 0xf2e4c8,
  blue: 0x2a58cc,
  blueDark: 0x1a3a90,
  blueLight: 0x6c95f2,
  gold: 0xf3c650,
  goldDark: 0xb98a24,
  goldLight: 0xfff2b8,
  shoe: 0x2d5ed8,
  shoeDark: 0x1a3888,
  shoeLight: 0x8cb0ff,
  sole: 0x2a1d2c,
  pom: 0xe8333a,
  pomLight: 0xff9a86,
  fez: 0xd5293a,
  fezDark: 0x951a28,
  fezLight: 0xff6f70,
  tassel: 0x1f1a26,
  nail: 0x4a3f52,
  thread: 0xf7efd8,
  dust: 0xe3d4b4,
  dustDark: 0xb9a37f,
  star: 0xffd84a,
} as const;

// --- Layout (model units: feet at the origin, facing +Z) ------------------------------
/** Height of the centre of gravity: the leap's flip pivot. */
const COG_Y = 1.12;
/** Centre-of-gravity height lying flat (belly-flop, or flat on his back). */
const LIE_Y = 0.21;
/** How far ahead of his root he lands, so his body lies clear of the plant he jumped. */
const LAND_Z = 0.34;
const HEAD_C = new Vector3(0, 2.03, 0.01);
const HEAD_R = new Vector3(0.232, 0.25, 0.236);
const HAIR_R = HEAD_R.clone().multiplyScalar(1.045);
const EYE_R = 0.064;
/** Lids are built part-open; blinking rotates them down. */
const LID_TILT = -1.02;
/** Width of one unitard stripe. */
const STRIPE = 0.085;
const TORSO: readonly (readonly [number, number])[] = [
  [0.002, 0.872],
  [0.08, 0.878],
  [0.138, 0.898],
  [0.168, 0.94],
  [0.176, 0.995],
  [0.166, 1.06],
  [0.152, 1.12],
  [0.15, 1.18],
  [0.162, 1.26],
  [0.186, 1.34],
  [0.2, 1.42],
  [0.2, 1.49],
  [0.188, 1.54],
  [0.155, 1.58],
  [0.105, 1.605],
  [0.065, 1.615],
];
const TORSO_Z = 0.76;
const L_SHOULDER = new Vector3(0.212, 1.545, -0.012);
const L_ELBOW = new Vector3(0.262, 1.225, -0.045);
const L_WRIST = new Vector3(0.29, 0.93, -0.012);
const L_HIP = new Vector3(0.092, 0.97, 0);
const L_KNEE = new Vector3(0.097, 0.565, 0.028);
const L_ANKLE = new Vector3(0.1, 0.155, -0.02);

/** The head and hands are built life-size and scaled up on their bones. */
const HEAD_SCALE = 1.12;
const HAND_SCALE = 1.25;

const TAU = Math.PI * 2;
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const col = (c: ColorRepresentation) => new Color(c);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Rises from a to b, holds, falls from c to d. */
const bump = (x: number, a: number, b: number, c: number, d: number) => smoothstep(a, b, x) * (1 - smoothstep(c, d, x));
/** Fades in over [a, b] and holds until `end` (when the next pose has fully taken over). */
const hold = (x: number, a: number, b: number, end: number) => (x < end ? smoothstep(a, b, x) : 0);
const qFrom = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z));
const qAlong = (dir: Vector3, from = v(0, 0, 1)) => new Quaternion().setFromUnitVectors(from, dir.clone().normalize());
const mirror = (p: Vector3, s: number) => v(p.x * s, p.y, p.z);

function chestPush(y: number): number {
  return 0.045 * bump(y, 1.22, 1.34, 1.46, 1.56);
}

function torsoRadius(y: number): number {
  const p = TORSO;
  if (y <= p[0]![1]) return p[0]![0];
  for (let i = 1; i < p.length; i++) {
    const [r1, y1] = p[i]!;
    const [r0, y0] = p[i - 1]!;
    if (y <= y1) return lerp(r0, r1, (y - y0) / (y1 - y0));
  }
  return p[p.length - 1]![0];
}

/** A point on the unitard at height y, angle phi (0 = front, +π/2 = his left), pushed out by `out`. */
function torsoPoint(y: number, phi: number, out = 0): Vector3 {
  const r = torsoRadius(y) + out;
  const front = Math.max(0, Math.cos(phi));
  let z = Math.cos(phi) * r * TORSO_Z + chestPush(y) * Math.pow(front, 1.5);
  if (z < 0) z *= 0.92;
  return v(Math.sin(phi) * r, y, z);
}

function blobAt(center: Vector3, radii: Vector3, seed: number, bottom: ColorRepresentation, top: ColorRepresentation, detail = 2, roughness = 0.08, q = new Quaternion()): BufferGeometry {
  const g = paintGradient(blobGeometry({ detail, seed, roughness }), bottom, top, { speckle: 0.04, seed });
  return g.applyMatrix4(new Matrix4().compose(center, q, radii));
}

function sphere(center: Vector3, r: number, w = 12, h = 8): BufferGeometry {
  return new SphereGeometry(r, w, h).translate(center.x, center.y, center.z);
}

function ellipsoid(center: Vector3, radii: Vector3, q = new Quaternion(), w = 14, h = 10): BufferGeometry {
  return new SphereGeometry(1, w, h).applyMatrix4(new Matrix4().compose(center, q, radii));
}

/** Paints with a function that fills a Color (no tuple juggling). */
function paint(g: BufferGeometry, fn: (p: Vector3, out: Color) => void): BufferGeometry {
  const k = new Color();
  return paintBy(g, (p, out) => {
    fn(p, k);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
}

/** A tube along a curve whose radius varies along its length. */
function taperTube(curve: Curve<Vector3>, segments: number, radial: number, radius: (t: number) => number): BufferGeometry {
  const tube = new TubeGeometry(curve, segments, 1, radial, false);
  const pos = tube.attributes.position as BufferAttribute;
  const p = new Vector3();
  const centre = new Vector3();
  for (let i = 0; i <= segments; i++) {
    curve.getPointAt(i / segments, centre);
    const r = radius(i / segments);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(r).add(centre);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
  }
  tube.computeVertexNormals();
  return tube;
}

/** Flattens a tube (from `taperTube`) across `normal`, into a ribbon `ratio` as thick as it is wide. */
function flatten(tube: BufferGeometry, curve: Curve<Vector3>, segments: number, radial: number, normal: Vector3, ratio: number): BufferGeometry {
  const pos = tube.attributes.position as BufferAttribute;
  const n = normal.clone().normalize();
  const p = new Vector3();
  const centre = new Vector3();
  for (let i = 0; i <= segments; i++) {
    curve.getPointAt(i / segments, centre);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, k).sub(centre);
      p.addScaledVector(n, -p.dot(n) * (1 - ratio)).add(centre);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
  }
  tube.computeVertexNormals();
  return tube;
}

/**
 * A capsule with extra rings along its length, so stripes can be painted
 * crisply and long limbs bend smoothly.
 */
function limb(a: Vector3, b: Vector3, ra: number, rb: number, radial = 12, rows = 8, caps = 3): BufferGeometry {
  const length = a.distanceTo(b);
  const profile: Vector2[] = [];
  for (let i = 0; i <= caps; i++) {
    const t = -Math.PI / 2 + (i / caps) * (Math.PI / 2);
    profile.push(new Vector2(Math.max(1e-4, ra * Math.cos(t)), ra * Math.sin(t)));
  }
  for (let i = 1; i < rows; i++) {
    const k = i / rows;
    profile.push(new Vector2(lerp(ra, rb, k), length * k));
  }
  for (let i = 0; i <= caps; i++) {
    const t = (i / caps) * (Math.PI / 2);
    profile.push(new Vector2(Math.max(1e-4, rb * Math.cos(t)), length + rb * Math.sin(t)));
  }
  const g = new LatheGeometry(profile, radial);
  const q = new Quaternion().setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyMatrix4(new Matrix4().compose(a, q, v(1, 1, 1)));
}

/** Skin weights for a tube built by `taperTube`, by how far along it each ring is. */
function byRing(segments: number, radial: number, fn: (t: number) => [string, string, number]): (p: Vector3) => [string, string, number] {
  let i = 0;
  return () => fn(Math.floor(i++ / (radial + 1)) / segments);
}

/** A five-pointed cartoon star. */
function starShape(size: number, inner = 0.46): Shape {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + Math.PI / 2;
    const rr = (i % 2 === 0 ? 1 : inner) * size;
    if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  shape.closePath();
  return shape;
}

function starGeometry(size: number): BufferGeometry {
  const g = new ExtrudeGeometry(starShape(size), { depth: size * 0.3, bevelEnabled: true, bevelThickness: size * 0.12, bevelSize: size * 0.12, bevelSegments: 1 });
  return g.translate(0, 0, -size * 0.15);
}

/** A ragged-edged patch, curved to sit on a surface of radius `bend`. Built facing +Y. */
function raggedPatch(radius: number, bend: number, seed: number, points = 26): BufferGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * TAU;
    const jag = i % 2 === 0 ? 1 : 0.72 + 0.12 * Math.sin(i * 1.7 + seed);
    const rr = radius * jag * (0.85 + 0.25 * valueNoise3(Math.cos(a) * 2 + seed, Math.sin(a) * 2, seed, 3));
    pts.push(new Vector2(Math.cos(a) * rr * 1.15, Math.sin(a) * rr));
  }
  const g = new ShapeGeometry(new Shape(pts), 1);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, -(x * x + z * z) / (2 * bend));
  }
  g.computeVertexNormals();
  return g;
}

// --- Paint ------------------------------------------------------------------------------
const RED = col(C.red);
const RED_DARK = col(C.redDark);
const YELLOW = col(C.yellow);
const YELLOW_DARK = col(C.yellowDark);
const FADED = col(C.faded);
const SKIN = col(C.skin);
const LIGHT_DIR = new Vector3(0.3, 0.8, 0.52).normalize();

/** The unitard: bold horizontal stripes, sun-faded in patches, grimier low down. */
function unitard(p: Vector3, out: Color, shade = 0): Color {
  const band = Math.sin((p.y / STRIPE) * Math.PI);
  const k = smoothstep(-0.22, 0.22, band);
  const low = 1 - smoothstep(0.2, 0.9, p.y);
  out.copy(RED).lerp(RED_DARK, low * 0.35 + shade).lerp(YELLOW.clone().lerp(YELLOW_DARK, low * 0.5 + shade), k);
  const n = fbm3(p.x * 5.5 + 3, p.y * 5.5, p.z * 5.5, 11);
  out.lerp(FADED, smoothstep(0.58, 0.82, n) * 0.28);
  return out;
}

/** Skin: grey-green zombie, a little darker low down. */
function skinPaint(g: BufferGeometry, seed: number, lo = 0.7, hi = 2.2): BufferGeometry {
  const dark = col(C.skinDark);
  const light = col(C.skinLight);
  return paint(g, (p, out) => {
    const n = valueNoise3(p.x * 22 + seed, p.y * 22, p.z * 22, seed);
    out.copy(dark).lerp(SKIN, smoothstep(lo, hi, p.y) * 0.7 + 0.3).lerp(light, smoothstep(0.62, 0.95, n) * 0.25);
  });
}

/** Glossy pomaded black (hair and moustache): comb strands and a bright sheen. */
function glossBlack(g: BufferGeometry, center: Vector3, strands: number, shine: ColorRepresentation, base: ColorRepresentation = C.hair): BufferGeometry {
  const k0 = col(base);
  const mid = col(C.hairMid);
  const hi = col(shine);
  const n = new Vector3();
  return paint(g, (p, out) => {
    n.copy(p).sub(center).normalize();
    const strand = Math.sin(p.x * strands) * 0.5 + 0.5;
    const sheen = Math.pow(Math.max(0, n.dot(LIGHT_DIR)), 9);
    out.copy(k0).lerp(mid, strand * 0.45).lerp(hi, sheen * 0.75);
  });
}

// --- Rig ---------------------------------------------------------------------------------

/** Things that can come off in battle, keyed by the bone that carries them. */
type LooseKey = "hat" | "pomL";
const LOOSE_KEYS: readonly LooseKey[] = ["hat", "pomL"];

interface AcrobatAssets {
  rig: RigTemplate;
  /** Stand-alone copies of each loose part, centred on its bone's pivot. */
  loose: Record<LooseKey, BufferGeometry>;
  /** A torn-off scrap of striped unitard. */
  scrap: BufferGeometry;
  /** Ground probes: the outermost points of his head, hands, knees and shoes (bone-local, xyz triples). */
  probes: { bone: string; points: Float32Array }[];
}

/** Bones whose outermost points are kept out of the lawn while he crashes, sprawls and gets up. */
const PROBE_BONES = ["head", "jaw", "hat", ...["foot", "toe", "curl", "pom", "shin", "forearm", "hand", "fingers"].flatMap((n) => [`${n}L`, `${n}R`])];

/** For each probe bone, the vertices furthest out in 14 directions (rigidly bound ones only). */
function groundProbes(rig: RigTemplate): AcrobatAssets["probes"] {
  const g = rig.geometry;
  const pos = g.getAttribute("position");
  const si = g.getAttribute("skinIndex");
  const sw = g.getAttribute("skinWeight");
  const dirs: Vector3[] = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const n = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (n === 1 || n === 3) dirs.push(v(x, y, z).normalize());
      }
    }
  }
  return PROBE_BONES.map((name) => {
    const index = rig.bones.findIndex((spec) => spec.name === name);
    const at = rig.bones[index]!.at;
    const best = dirs.map(() => ({ d: Number.NEGATIVE_INFINITY, i: -1 }));
    for (let i = 0; i < pos.count; i++) {
      if (si.getX(i) !== index || sw.getX(i) < 0.5) continue;
      for (let k = 0; k < dirs.length; k++) {
        const d = dirs[k]!.x * pos.getX(i) + dirs[k]!.y * pos.getY(i) + dirs[k]!.z * pos.getZ(i);
        if (d > best[k]!.d) best[k] = { d, i };
      }
    }
    const ids = [...new Set(best.filter((b) => b.i >= 0).map((b) => b.i))];
    const points = new Float32Array(ids.length * 3);
    ids.forEach((i, k) => points.set([pos.getX(i) - at.x, pos.getY(i) - at.y, pos.getZ(i) - at.z], k * 3));
    return { bone: name, points };
  });
}

/** Dust puffs (bones under the root), in model space. */
const DUST = 5;
/** Where the dizzy-star ring sits in the bind pose. */
const HALO_AT = new Vector3(0, 2.32, 0);
const STAR_RING = 0.34;

function buildRig(): AcrobatAssets {
  const r = new RigBuilder();
  const loose = new Map<LooseKey, PartBuilder>();
  /** Adds a part to the rig, and a copy to the stand-alone piece that can come off. */
  const shed = (geometry: BufferGeometry, bone: string, piece: LooseKey, options: PartOptions = {}) => {
    let builder = loose.get(piece);
    if (!builder) loose.set(piece, (builder = new PartBuilder()));
    builder.add(geometry.clone(), options);
    r.add(geometry, bone, options);
  };

  // --- Landmarks -------------------------------------------------------------------------
  const eyeSurf = [1, -1].map((s) => onEllipsoid(HEAD_C, HEAD_R, v(s * 0.41, 0.2, 0.89)));
  const eyes = eyeSurf.map((e) => e.point.clone().addScaledVector(e.normal, -0.034));
  const eyeN = eyeSurf.map((e) => e.normal.clone());
  const browC = [1, -1].map((s) => onEllipsoid(HEAD_C, HEAD_R, v(s * 0.42, 0.5, 0.78)).point);
  const noseRoot = onEllipsoid(HEAD_C, HEAD_R, v(0, 0.02, 1));
  const noseTip = noseRoot.point.clone().add(v(0, -0.055, 0.06));
  const stacheRoot = v(0, noseTip.y - 0.062, noseTip.z - 0.035);
  const hatBase = onEllipsoid(HEAD_C, HAIR_R, v(0.3, 1, -0.08));
  const hatQ = qAlong(hatBase.normal, v(0, 1, 0)).multiply(qFrom(-0.08, 0, -0.12));
  const HAT_M = new Matrix4().compose(hatBase.point.clone().addScaledVector(hatBase.normal, -0.03), hatQ, v(1, 1, 1));
  const hatAt = v(0, 0, 0).applyMatrix4(HAT_M);
  const tasselAt = v(0, 0.142, 0).applyMatrix4(HAT_M);
  const curlAt = onEllipsoid(HEAD_C, HAIR_R, v(0.05, 0.66, 0.75)).point;
  const sashAt = torsoPoint(1.1, 1.2, 0.03);

  // --- Skeleton --------------------------------------------------------------------------
  r.bone("root", [0, 0, 0])
    .bone("cog", [0, COG_Y, 0], "root")
    .bone("hips", [0, 1.0, 0], "cog")
    .bone("spine", [0, 1.18, 0], "hips")
    .bone("chest", [0, 1.38, 0], "spine")
    .bone("neck", [0, 1.6, 0], "chest")
    .bone("head", [0, 1.8, 0.01], "neck")
    .bone("jaw", [0, 1.9, -0.03], "head")
    .bone("lidL", eyes[0]!, "head")
    .bone("lidR", eyes[1]!, "head")
    .bone("pupilL", eyes[0]!, "head")
    .bone("pupilR", eyes[1]!, "head")
    .bone("browL", browC[0]!, "head")
    .bone("browR", browC[1]!, "head")
    .bone("stacheL", stacheRoot, "head")
    .bone("stacheTipL", stacheRoot.clone().add(v(0.17, -0.01, -0.06)), "stacheL")
    .bone("stacheR", stacheRoot, "head")
    .bone("stacheTipR", stacheRoot.clone().add(v(-0.17, -0.01, -0.06)), "stacheR")
    .bone("kissCurl", curlAt, "head")
    .bone("hat", hatAt, "head")
    .bone("tassel", tasselAt, "hat")
    .bone("tearChest", torsoPoint(1.33, 0.5), "chest")
    .bone("sash", sashAt, "hips")
    .bone("halo", HALO_AT, "root");
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    r.bone(`star${i}`, HALO_AT.clone().add(v(Math.sin(a) * STAR_RING, 0, Math.cos(a) * STAR_RING)), "halo");
  }
  for (let i = 0; i < DUST; i++) r.bone(`dust${i}`, [(i - 2) * 0.45, 0.08, 0], "root");
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    const x = s * L_ANKLE.x;
    r.bone(`upperArm${L}`, mirror(L_SHOULDER, s), "chest")
      .bone(`forearm${L}`, mirror(L_ELBOW, s), `upperArm${L}`)
      .bone(`hand${L}`, mirror(L_WRIST, s), `forearm${L}`)
      .bone(`fingers${L}`, mirror(L_WRIST, s).add(v(0, -0.1, 0)), `hand${L}`)
      .bone(`thigh${L}`, mirror(L_HIP, s), "hips")
      .bone(`shin${L}`, mirror(L_KNEE, s), `thigh${L}`)
      .bone(`foot${L}`, mirror(L_ANKLE, s), `shin${L}`)
      .bone(`toe${L}`, [x, 0.07, 0.27], `foot${L}`)
      .bone(`curl${L}`, [x, 0.27, 0.37], `toe${L}`)
      .bone(`pom${L}`, [x, 0.19, 0.36], `curl${L}`);
  }
  r.bone("tearHip", [0.16, 0.8, 0.02], "thighL");
  r.bone("tearKnee", [0.1, 0.56, 0.08], "shinL");

  // --- Head --------------------------------------------------------------------------------
  const blush = col(C.blush);
  const cheeks = [1, -1].map((s) => onEllipsoid(HEAD_C, HEAD_R, v(s * 0.55, -0.32, 0.76)).point);
  const faceSkin = (g: BufferGeometry, seed: number) =>
    paint(g, (p, out) => {
      const n = valueNoise3(p.x * 26 + seed, p.y * 26, p.z * 26, seed);
      out.copy(col(C.skinDark)).lerp(SKIN, smoothstep(1.72, 1.95, p.y)).lerp(col(C.skinLight), smoothstep(2.0, 2.28, p.y) * 0.7 + smoothstep(0.7, 0.95, n) * 0.15);
      for (const ch of cheeks) out.lerp(blush, (1 - smoothstep(0.02, 0.09, p.distanceTo(ch))) * 0.55);
    });
  r.add(faceSkin(blobAt(HEAD_C, HEAD_R, 31, C.skinDark, C.skinLight, 5, 0.02), 1), "head");

  // Smile apples framing the grin.
  for (const s of [1, -1]) {
    const at = onEllipsoid(HEAD_C, HEAD_R, v(s * 0.5, -0.42, 0.75));
    r.add(faceSkin(blobAt(at.point.clone().addScaledVector(at.normal, -0.025), v(0.068, 0.052, 0.058), 40 + s, C.skin, C.skinLight, 3, 0.02, qAlong(at.normal)), 2), "head");
  }

  // The long showman's jaw with a jutting chin, on its own bone so it can drop.
  r.add(faceSkin(blobAt(v(0, 1.79, 0.035), v(0.152, 0.1, 0.152), 34, C.skinDark, C.skin, 4, 0.025, qFrom(0.1, 0, 0)), 3), "jaw");
  r.add(faceSkin(blobAt(v(0, 1.722, 0.122), v(0.058, 0.044, 0.056), 35, C.skinDark, C.skin, 2, 0.03), 4), "jaw");

  // The grin: a dark mouth bent into a smile, a row of big teeth (one gold, one missing).
  const smile = (x: number) => 2.4 * x * x;
  const wrapZ = (x: number) => -2.2 * x * x;
  const bend = (g: BufferGeometry) => {
    const pos = g.attributes.position as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setY(i, pos.getY(i) + smile(x));
      pos.setZ(i, pos.getZ(i) + wrapZ(x));
    }
    g.computeVertexNormals();
    return g;
  };
  const mouthY = stacheRoot.y - 0.05;
  const faceZ = HEAD_C.z + HEAD_R.z * Math.sqrt(1 - ((mouthY - HEAD_C.y) / HEAD_R.y) ** 2);
  r.add(bend(ellipsoid(v(0, 0, 0), v(0.125, 0.058, 0.05), new Quaternion(), 18, 10)).translate(0, mouthY - 0.014, faceZ - 0.04), "head", { color: C.mouth });
  {
    const teeth = bend(new BoxGeometry(0.2, 0.038, 0.03, 14, 1, 1)).translate(0, mouthY, faceZ + 0.006);
    const gold = col(C.gold);
    const ivory = col(C.teeth);
    r.add(paint(teeth, (p, out) => {
      const slot = (p.x + 0.1) / 0.0333;
      const edge = Math.abs(slot - Math.round(slot));
      const tooth = Math.floor(slot);
      if (tooth === 1 && p.y < mouthY + smile(p.x) + 0.002) out.set(C.mouth);
      else if (tooth === 4) out.copy(gold).lerp(col(C.goldLight), smoothstep(mouthY, mouthY + 0.02, p.y - smile(p.x)) * 0.6);
      else out.copy(ivory);
      if (edge < 0.08) out.multiplyScalar(0.72);
    }), "head");
  }
  // Lower lip and lower teeth ride on the jaw.
  {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const x = -0.115 + (i / 8) * 0.23;
      pts.push(v(x, mouthY - 0.03 + smile(x) * 1.05, faceZ + 0.006 + wrapZ(x) - 0.004));
    }
    const curve = new CatmullRomCurve3(pts);
    r.add(taperTube(curve, 20, 6, (t) => 0.008 + 0.011 * Math.sin(t * Math.PI)), "jaw", { color: C.lip });
    r.add(bend(new BoxGeometry(0.16, 0.022, 0.024, 10, 1, 1)).translate(0, mouthY - 0.024, faceZ - 0.012), "jaw", { color: C.teeth });
    r.add(ellipsoid(v(0, mouthY - 0.04, faceZ - 0.06), v(0.07, 0.022, 0.05), new Quaternion(), 10, 6), "jaw", { color: C.tongue });
  }

  // A big bulbous nose with a rosy tip.
  {
    const tip = col(C.noseTip);
    const nosePaint = (g: BufferGeometry) =>
      paint(g, (p, out) => {
        out.copy(SKIN).lerp(col(C.skinLight), smoothstep(-0.02, 0.04, p.y - noseTip.y) * 0.4).lerp(tip, (1 - smoothstep(0.02, 0.07, p.distanceTo(noseTip.clone().add(v(0, 0, 0.03))))) * 0.7);
      });
    r.add(nosePaint(taperedCapsule(noseRoot.point.clone().add(v(0, 0.06, -0.025)), noseTip.clone().add(v(0, 0.02, -0.02)), 0.03, 0.04, 10, 3)), "head");
    r.add(nosePaint(blobAt(noseTip, v(0.062, 0.056, 0.06), 36, C.skin, C.skinLight, 3, 0.03)), "head");
    for (const s of [1, -1]) {
      r.add(nosePaint(blobAt(noseTip.clone().add(v(s * 0.045, -0.018, -0.022)), v(0.026, 0.024, 0.026), 37 + s, C.skin, C.skin, 1, 0.03)), "head");
      r.add(sphere(noseTip.clone().add(v(s * 0.022, -0.045, 0.012)), 0.011, 6, 4), "head", { color: C.mouth });
    }
  }

  // Eyes: big, pale and a little bloodshot-yellow, with bright showman-blue irises.
  for (let i = 0; i < 2; i++) {
    const c = eyes[i]!;
    r.add(paint(sphere(c, EYE_R, 14, 10), (p, out) => {
      out.copy(col(C.eyeShade)).lerp(col(C.eye), smoothstep(-EYE_R, EYE_R * 0.4, p.y - c.y));
    }), "head");
    // The iris looks straight ahead (bone rotation turns the eye).
    const look = v(i === 0 ? -0.06 : 0.06, 0.02, 1).normalize();
    const q = qAlong(look);
    const at = c.clone().addScaledVector(look, EYE_R * 0.93);
    const pupil = i === 0 ? "pupilL" : "pupilR";
    r.add(new SphereGeometry(1, 12, 8).applyMatrix4(new Matrix4().compose(at, q, v(0.036, 0.038, 0.014))), pupil, { color: C.iris });
    r.add(new SphereGeometry(1, 10, 6).applyMatrix4(new Matrix4().compose(at.clone().addScaledVector(look, 0.006), q, v(0.019, 0.021, 0.01))), pupil, { color: C.pupil });
    r.add(sphere(at.clone().addScaledVector(look, 0.014).add(v(0.011, 0.013, 0)), 0.0085, 6, 4), pupil, { color: 0xffffff });
    // Baggy lower lid.
    const bagAt = c.clone().add(v(0, -EYE_R * 0.78, 0.012));
    r.add(paint(blobAt(bagAt, v(EYE_R * 1.02, EYE_R * 0.42, EYE_R * 0.6), 60 + i, C.bags, C.lid, 2, 0.04), (p, out) => {
      out.copy(col(C.bags)).lerp(col(C.lid), smoothstep(-0.02, 0.01, bagAt.y - p.y));
    }), "head");
  }

  // Upper lids: skin caps with a dark lash rim, rotated down to blink and squint.
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const c = eyes[i]!;
    const n = eyeN[i]!;
    const lidR = EYE_R * 1.1;
    const cap = new SphereGeometry(lidR, 18, 8, 0, TAU, 0, 1.75);
    paint(cap, (p, out) => {
      const theta = Math.acos(Math.min(1, Math.max(-1, p.y / lidR)));
      out.copy(col(C.lid)).lerp(col(C.lidDark), smoothstep(0.9, 1.5, theta)).lerp(col(C.brow), smoothstep(1.55, 1.72, theta));
    });
    cap.applyMatrix4(new Matrix4().makeRotationX(LID_TILT));
    cap.applyMatrix4(new Matrix4().makeRotationY(Math.atan2(n.x, n.z) * 0.6));
    cap.translate(c.x, c.y, c.z);
    r.add(cap, s > 0 ? "lidL" : "lidR");
  }

  // Brows: thick, glossy, high-arched showman brows.
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const pts = [
      [0.16, 0.42],
      [0.32, 0.55],
      [0.52, 0.56],
      [0.7, 0.42],
    ].map(([x, y]) => {
      const e = onEllipsoid(HEAD_C, HEAD_R, v(s * x!, y!, 0.8));
      return e.point.addScaledVector(e.normal, 0.012);
    });
    const brow = taperTube(new CatmullRomCurve3(pts), 14, 6, (t) => 0.024 * (0.55 + 0.45 * Math.sin(Math.min(1, t * 1.6 + 0.15) * Math.PI)));
    r.add(glossBlack(brow, HEAD_C, 300, C.hairMid, C.brow), s > 0 ? "browL" : "browR");
  }

  // Ears.
  for (const s of [1, -1]) {
    const earC = v(s * 0.235, 2.0, -0.01);
    r.add(skinPaint(blobAt(earC, v(0.035, 0.07, 0.048), 38 + s, C.skinDark, C.skin, 2, 0.06, qFrom(0, s * 0.5, s * -0.12)), 5), "head");
    r.add(blobAt(earC.clone().add(v(s * 0.012, 0, 0.012)), v(0.018, 0.045, 0.026), 39 + s, C.skinDeep, C.skinDark, 1, 0.05, qFrom(0, s * 0.5, s * -0.12)), "head");
  }

  // Slicked-back pomaded hair: a glossy cap with comb lines, sideburns and a kiss curl.
  {
    const cap = new SphereGeometry(1, 28, 12, 0, TAU, 0, 1.22);
    cap.rotateX(-0.5);
    cap.applyMatrix4(new Matrix4().compose(HEAD_C, new Quaternion(), HAIR_R));
    r.add(glossBlack(cap, HEAD_C, 260, C.hairShine), "head");
    for (const s of [1, -1]) {
      const top = onEllipsoid(HEAD_C, HAIR_R, v(s * 0.92, 0.12, 0.34)).point;
      const bottom = onEllipsoid(HEAD_C, HEAD_R, v(s * 0.94, -0.22, 0.3)).point;
      r.add(glossBlack(taperedCapsule(top, bottom, 0.03, 0.018, 8, 2).scale(1, 1, 1), HEAD_C, 200, C.hairMid), "head");
    }
    // The kiss curl: a tight spiral hanging onto the forehead.
    const pts: Vector3[] = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      const a = -Math.PI * 0.5 + t * Math.PI * 2.6;
      const rr = 0.04 * (1 - 0.62 * t);
      pts.push(curlAt.clone().add(v(0.01 + Math.cos(a) * rr * 0.9, -0.04 - Math.sin(a) * rr, 0.012 + 0.012 * t)));
    }
    pts.unshift(curlAt.clone().add(v(-0.02, 0.03, -0.01)));
    r.add(glossBlack(taperTube(new CatmullRomCurve3(pts), 40, 6, (t) => 0.014 * (1 - 0.55 * t)), curlAt.clone().add(v(0, -0.2, -0.1)), 200, C.hairMid), "kissCurl");
  }

  // --- The handlebar moustache: two waxed sweeps that curl up into spirals --------------------
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    const pts: Vector3[] = [
      stacheRoot.clone().add(v(s * -0.004, 0.004, 0.012)),
      stacheRoot.clone().add(v(s * 0.05, -0.006, 0.0)),
      stacheRoot.clone().add(v(s * 0.11, -0.014, -0.03)),
    ];
    // The curl: down and out, then up and over in a spiral facing forward.
    const cc = stacheRoot.clone().add(v(s * 0.2, 0.036, -0.07));
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const a = -Math.PI * 0.62 + t * Math.PI * 2.05;
      const rr = 0.06 * (1 - 0.6 * t);
      pts.push(cc.clone().add(v(s * Math.cos(a) * rr * 1.05, Math.sin(a) * rr, -0.01 * t)));
    }
    const curve = new CatmullRomCurve3(pts);
    const seg = 36;
    const rad = 7;
    const tube = taperTube(curve, seg, rad, (t) => (t < 0.16 ? lerp(0.028, 0.034, t / 0.16) : 0.034 * Math.pow(1 - (t - 0.16) / 0.84, 1.1) + 0.006));
    r.blend(glossBlack(tube, stacheRoot, 420, C.stacheShine, C.stache), byRing(seg, rad, (t) => [`stache${L}`, `stacheTip${L}`, smoothstep(0.32, 0.55, t)]));
  }

  // --- The fez: a small red pillbox with a gold band and a swinging tassel -----------------------
  {
    const profile: [number, number][] = [
      [0.0, 0.0],
      [0.108, 0.0],
      [0.111, 0.012],
      [0.104, 0.06],
      [0.094, 0.125],
      [0.088, 0.138],
      [0.06, 0.143],
      [0.0, 0.144],
    ];
    const lathe = new LatheGeometry(profile.map(([rr, y]) => new Vector2(rr, y)), 26);
    const fez = paint(lathe, (p, out) => {
      const sheen = smoothstep(0.4, 1, (p.x * 0.4 + p.z * 0.8) / 0.1);
      out.copy(col(C.fezDark)).lerp(col(C.fez), smoothstep(0.0, 0.1, p.y)).lerp(col(C.fezLight), sheen * 0.45);
      if (p.y < 0.032 && p.y > 0.004) out.copy(col(C.goldDark)).lerp(col(C.gold), smoothstep(0.004, 0.026, p.y)).lerp(col(C.goldLight), sheen * 0.5);
    });
    shed(fez.applyMatrix4(HAT_M), "hat", "hat");
    shed(sphere(v(0, 0.145, 0), 0.016, 8, 6).applyMatrix4(HAT_M), "hat", "hat", { color: C.goldDark });
    // Tassel: a cord over the side and a black-and-gold tuft.
    const cord = new CatmullRomCurve3([v(0, 0.146, 0), v(-0.035, 0.158, -0.02), v(-0.08, 0.14, -0.045), v(-0.105, 0.085, -0.055)]);
    shed(taperTube(cord, 12, 5, () => 0.007).applyMatrix4(HAT_M), "tassel", "hat", { color: C.tassel });
    shed(sphere(v(-0.105, 0.082, -0.055), 0.016, 8, 6).applyMatrix4(HAT_M), "tassel", "hat", { color: C.gold });
    const tuft = new ConeGeometry(0.03, 0.08, 12, 2, true).translate(-0.105, 0.035, -0.055);
    shed(paint(tuft.applyMatrix4(HAT_M), (p, out) => out.set(Math.sin(p.x * 900 + p.z * 700) > 0.3 ? C.tassel : 0x3a3346)), "tassel", "hat");
  }

  // --- Neck --------------------------------------------------------------------------------------
  r.add(skinPaint(limb(v(0, 1.54, -0.005), v(0, 1.88, 0.015), 0.062, 0.058, 12, 4), 6, 1.5, 1.9), "neck");
  r.add(skinPaint(blobAt(v(0, 1.7, 0.052), v(0.02, 0.028, 0.02), 41, C.skin, C.skinLight, 1, 0.05), 7), "neck");

  // --- The unitard torso: lathe, stripes, a scoop neck and tank straps -------------------------------
  const torsoPts = new CatmullRomCurve3(TORSO.map(([rr, y]) => v(rr, y, 0))).getPoints(34).map((p) => new Vector2(p.x, p.y));
  const lathe = new LatheGeometry(torsoPts, 32);
  lathe.deleteAttribute("uv");
  lathe.deleteAttribute("normal");
  const torso = mergeVertices(lathe, 1e-4);
  {
    const pos = torso.attributes.position as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const rr = Math.hypot(x, z);
      const front = rr > 1e-6 ? Math.max(0, z / rr) : 0;
      let nz = z * TORSO_Z + chestPush(y) * Math.pow(front, 1.5);
      if (nz < 0) nz *= 0.92;
      pos.setXYZ(i, x, y, nz);
    }
    torso.computeVertexNormals();
  }
  const skinTop = col(C.skinLight);
  paint(torso, (p, out) => {
    const ax = Math.abs(p.x);
    const neckline = p.z > 0 ? 1.47 + 1.9 * ax * ax : 1.53 + 1.2 * ax * ax;
    const strap = ax > 0.07 && ax < 0.138;
    const fabric = p.y < neckline || (strap && p.y < 1.6);
    if (fabric) {
      unitard(p, out);
      if (strap && p.y > neckline - 0.01) out.copy(RED_DARK);
      // A darker hem line where the fabric meets skin.
      if (!strap && p.y > neckline - 0.014) out.multiplyScalar(0.7);
    } else out.copy(SKIN).lerp(skinTop, smoothstep(1.45, 1.62, p.y) * 0.4);
    out.multiplyScalar(lerp(0.85, 1, smoothstep(0.88, 1.05, p.y)));
  });
  const torsoWeights = (p: Vector3): [string, string, number] => {
    if (p.y < 1.0) return ["hips", "hips", 0];
    if (p.y < 1.24) return ["hips", "spine", smoothstep(1.02, 1.24, p.y)];
    return ["spine", "chest", smoothstep(1.26, 1.44, p.y)];
  };
  r.blend(torso, torsoWeights);

  // Cummerbund: a deep blue band with gold piping, spangled with gold stars, knotted at the left hip.
  {
    const band: Vector2[] = [];
    for (let k = 0; k <= 10; k++) {
      const y = 1.04 + (k / 10) * 0.15;
      const bulge = Math.sin((k / 10) * Math.PI);
      band.push(new Vector2(torsoRadius(y) + 0.012 + 0.01 * bulge, y));
    }
    const ring = new LatheGeometry(band, 32);
    const pos = ring.attributes.position as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const rr = Math.hypot(x, z);
      const front = rr > 1e-6 ? Math.max(0, z / rr) : 0;
      let nz = z * TORSO_Z + chestPush(y) * Math.pow(front, 1.5);
      if (nz < 0) nz *= 0.92;
      pos.setZ(i, nz);
    }
    ring.computeVertexNormals();
    const blue = col(C.blue);
    const blueDark = col(C.blueDark);
    const blueLight = col(C.blueLight);
    paint(ring, (p, out) => {
      const pleat = Math.sin((p.y - 1.04) * 140) * 0.5 + 0.5;
      out.copy(blueDark).lerp(blue, 0.55 + 0.45 * pleat).lerp(blueLight, smoothstep(0.75, 1, p.z / 0.2) * 0.3);
      if (p.y < 1.054 || p.y > 1.176) out.set(C.gold);
    });
    r.blend(ring, torsoWeights);
    for (const phi of [-0.75, -0.38, 0, 0.38]) {
      const at = torsoPoint(1.115, phi, 0.024);
      const n = v(Math.sin(phi), 0, Math.cos(phi) * TORSO_Z).normalize();
      const star = new ExtrudeGeometry(starShape(0.026), { depth: 0.004, bevelEnabled: false });
      r.blend(placeAlong(star.rotateX(-Math.PI / 2), at, n), torsoWeights, { color: C.gold });
    }
  }
  // The sash knot and its two tails.
  r.add(blobAt(sashAt, v(0.045, 0.04, 0.035), 42, C.blueDark, C.blueLight, 2, 0.12, qFrom(0, 1.2, 0.3)), "hips");
  for (const [k, spread] of [
    [0, 0.03],
    [1, -0.02],
  ] as const) {
    const pts = [sashAt.clone(), sashAt.clone().add(v(0.025, -0.1, spread)), sashAt.clone().add(v(0.035, -0.22 - k * 0.03, spread * 2.2)), sashAt.clone().add(v(0.03, -0.3 - k * 0.04, spread * 3))];
    const curve = new CatmullRomCurve3(pts);
    const tail = flatten(taperTube(curve, 12, 8, (t) => 0.032 + 0.008 * t), curve, 12, 8, v(1, 0, 0.35), 0.22);
    paint(tail, (p, out) => {
      out.copy(col(C.blueDark)).lerp(col(C.blue), smoothstep(sashAt.y - 0.3, sashAt.y, p.y) * 0.6 + 0.4);
      if (p.y < sashAt.y - 0.28 - k * 0.04) out.set(C.gold);
    });
    r.add(tail, "sash");
  }

  // --- Arms: wiry zombie arms, blue wrist bands, bony hands -----------------------------------------
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    const S = mirror(L_SHOULDER, s);
    const El = mirror(L_ELBOW, s);
    const Wr = mirror(L_WRIST, s);
    r.add(skinPaint(sphere(S.clone().add(v(s * 0.008, 0.012, 0)), 0.064, 12, 8), 8), `upperArm${L}`);
    r.add(skinPaint(limb(S, El, 0.056, 0.044, 12, 6), 9), `upperArm${L}`);
    r.add(skinPaint(blobAt(El, v(0.05, 0.05, 0.05), 43 + s, C.skinDark, C.skin, 2, 0.08), 10), `forearm${L}`);
    r.add(skinPaint(limb(El, Wr, 0.045, 0.036, 12, 6), 11), `forearm${L}`);
    // Wrist band.
    const a = El.clone().lerp(Wr, 0.76);
    const b = El.clone().lerp(Wr, 0.97);
    r.add(paint(limb(a, b, 0.05, 0.048, 14, 4, 2), (p, out) => {
      const k = (p.y - b.y) / (a.y - b.y);
      out.set(C.blue);
      if (Math.abs(k - 0.5) < 0.14) out.set(C.yellow);
      if (k < 0.08 || k > 0.92) out.set(C.blueDark);
    }), `forearm${L}`);
    // Hand: a bony palm facing the thigh, four long fingers (their own bone, for fists) and a thumb.
    const hand = `hand${L}`;
    r.add(skinPaint(blobAt(Wr.clone().add(v(0, -0.058, 0.006)), v(0.026, 0.055, 0.046), 50 + s, C.skinDark, C.skin, 2, 0.05), 12), hand);
    for (let i = 0; i < 4; i++) {
      const z = -0.03 + i * 0.02;
      const len = [0.068, 0.084, 0.08, 0.064][i]!;
      const base = Wr.clone().add(v(s * -0.002, -0.1, z + 0.006));
      const mid = base.clone().add(v(s * -0.004, -len * 0.55, 0.004));
      const tip = base.clone().add(v(s * -0.009, -len, 0.008));
      r.add(skinPaint(taperedCapsule(base, mid, 0.0125, 0.011, 6, 2), 13), `fingers${L}`);
      r.add(skinPaint(sphere(mid, 0.0125, 6, 4), 13), `fingers${L}`);
      r.add(skinPaint(taperedCapsule(mid, tip, 0.011, 0.009, 6, 2), 13), `fingers${L}`);
      r.add(taperedCapsule(tip.clone().add(v(s * -0.003, 0.006, 0.002)), tip.clone().add(v(s * -0.006, -0.008, 0.003)), 0.008, 0.005, 5, 1), `fingers${L}`, { color: C.nail });
    }
    const thumbA = Wr.clone().add(v(s * -0.012, -0.045, 0.042));
    const thumbB = Wr.clone().add(v(s * -0.026, -0.1, 0.066));
    r.add(skinPaint(taperedCapsule(thumbA, thumbB, 0.013, 0.011, 6, 2), 14), hand);
    r.add(taperedCapsule(thumbB, thumbB.clone().add(v(s * -0.003, -0.012, 0.004)), 0.009, 0.005, 5, 1), hand, { color: C.nail });
  }

  // --- Legs: long striped legs, knobbly knees, bare ankles, enormous curly-toed shoes ------------------------
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    const H = v(s * L_HIP.x, 1.02, 0);
    const K = mirror(L_KNEE, s);
    const A = mirror(L_ANKLE, s);
    const cuff = v(A.x, 0.215, A.z + 0.005);
    const tmp = new Color();
    const stripes = (g: BufferGeometry, shade = 0) => paint(g, (p, out) => out.copy(unitard(p, tmp, shade)));
    r.add(stripes(limb(H, K, 0.08, 0.06, 12, 10)), `thigh${L}`);
    r.add(stripes(sphere(K, 0.061, 14, 8)), `shin${L}`);
    r.add(stripes(blobAt(K.clone().add(v(0, 0.01, 0.035)), v(0.045, 0.05, 0.035), 70 + s, C.red, C.red, 2, 0.06), 0.05), `shin${L}`);
    r.add(stripes(limb(K, cuff, 0.058, 0.043, 12, 9)), `shin${L}`);
    r.add(new TorusGeometry(0.045, 0.011, 6, 18).rotateX(Math.PI / 2).translate(cuff.x, cuff.y, cuff.z), `shin${L}`, { color: C.redDark });
    // Bare bony ankle.
    const foot = `foot${L}`;
    r.add(skinPaint(limb(v(A.x, 0.235, A.z), v(A.x, 0.12, A.z - 0.01), 0.036, 0.035, 10, 3), 15), foot);
    // The shoe: a long glossy blue boat with a dark sole and a gold collar.
    const shoeC = v(A.x, 0.07, 0.075);
    const shoeDark = col(C.shoeDark);
    const shoeBlue = col(C.shoe);
    const shoeLight = col(C.shoeLight);
    const sole = col(C.sole);
    const shoeBody = blobGeometry({ detail: 4, seed: 80, roughness: 0.02, flatBottom: 0.8 }).clone();
    shoeBody.applyMatrix4(new Matrix4().compose(shoeC, qFrom(0.06, 0, 0), v(0.088, 0.075, 0.205)));
    r.add(paint(shoeBody, (p, out) => {
      const nrm = (p.y - shoeC.y) / 0.075;
      const sheen = smoothstep(0.55, 0.95, nrm) * smoothstep(0.02, -0.05, Math.abs(p.x - A.x) - 0.04) * smoothstep(-0.12, 0.05, p.z - shoeC.z);
      out.copy(shoeDark).lerp(shoeBlue, smoothstep(-0.6, 0.2, nrm)).lerp(shoeLight, sheen * 0.7);
      if (p.y < 0.016) out.copy(sole);
    }), foot);
    r.add(new TorusGeometry(0.052, 0.013, 6, 20).rotateX(Math.PI / 2 + 0.25).translate(A.x, 0.13, -0.04), foot, { color: C.gold });
    // The curl: forward out of the toe, up and over in a spiral that ends in a pompom.
    const pts: Vector3[] = [v(A.x, 0.07, 0.17), v(A.x, 0.068, 0.25), v(A.x, 0.075, 0.31)];
    const cc = v(A.x, 0.185, 0.37);
    for (let k = 1; k <= 16; k++) {
      const t = k / 16;
      const a = -Math.PI / 2 + 0.35 + t * Math.PI * 2.05;
      const rr = 0.11 * (1 - 0.5 * t);
      pts.push(cc.clone().add(v(0, Math.sin(a) * rr, Math.cos(a) * rr)));
    }
    const curve = new CatmullRomCurve3(pts);
    const seg = 40;
    const rad = 8;
    const curl = taperTube(curve, seg, rad, (t) => lerp(0.05, 0.016, Math.pow(t, 0.8)));
    paint(curl, (p, out) => {
      out.copy(shoeBlue).lerp(shoeLight, smoothstep(0.012, 0.03, p.y - cc.y + (p.z - cc.z) * 0.3) * 0.35);
      if (p.y < 0.03) out.copy(sole);
    });
    r.blend(curl, byRing(seg, rad, (t) => (t < 0.16 ? [foot, `toe${L}`, smoothstep(0.06, 0.16, t)] : [`toe${L}`, `curl${L}`, smoothstep(0.32, 0.52, t)])));
    const pomAt = curve.getPointAt(1);
    const pom = blobGeometry({ detail: 2, seed: 90 + s, roughness: 0.28, frequency: 3 }).clone().applyMatrix4(new Matrix4().compose(pomAt, new Quaternion(), v(0.042, 0.042, 0.042)));
    const pomPaint = paint(pom, (p, out) => {
      out.copy(col(C.pom)).lerp(col(C.pomLight), smoothstep(-0.01, 0.04, p.y - pomAt.y + (p.z - pomAt.z) * 0.5) * 0.6);
    });
    if (s > 0) shed(pomPaint, `pom${L}`, "pomL");
    else r.add(pomPaint, `pom${L}`);
  }
  // A darned patch on the right thigh: a showman's mending.
  {
    const at = v(-0.14, 0.8, 0.05);
    const n = v(-0.62, 0, 0.78).normalize();
    const patch = new RoundedBoxGeometry(0.07, 0.008, 0.07, 2, 0.003);
    const pos = patch.attributes.position as BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) - (pos.getX(i) ** 2 + pos.getZ(i) ** 2) / 0.14);
    patch.computeVertexNormals();
    r.add(placeAlong(patch.rotateY(0.3), at, n), "thighR", { color: C.blue });
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + 0.4;
      const p0 = v(Math.cos(a) * 0.036, 0.004, Math.sin(a) * 0.036);
      const p1 = v(Math.cos(a) * 0.046, 0.004, Math.sin(a) * 0.046);
      r.add(placeAlong(taperedCapsule(p0, p1, 0.004, 0.004, 4, 1).rotateY(0.3), at, n), "thighR", { color: C.thread });
    }
  }

  // --- Hidden extras, grown in when needed -------------------------------------------------------------
  // Tears in the unitard: ragged holes showing skin, with a couple of loose threads.
  const tear = (bone: string, at: Vector3, n: Vector3, size: number, bend: number, seed: number) => {
    const g = raggedPatch(size, bend, seed);
    const edge = col(C.redDark);
    paint(g, (p, out) => {
      const d = Math.hypot(p.x / 1.15, p.z) / size;
      out.copy(col(C.skinLight)).lerp(col(C.skinDeep), smoothstep(0.25, 0.62, d));
      if (d > 0.62) out.copy(col(C.sole));
      if (d > 0.72) out.copy(edge).lerp(YELLOW, Math.sin(p.x * 140 + p.z * 60) > 0.2 ? 0.7 : 0);
    });
    r.add(placeAlong(g.translate(0, 0.006, 0), at, n, v(0, -1, 0)), bone);
    for (const dx of [-0.4, 0.35]) {
      const root = v(dx * size, 0.004, size * 0.8);
      const thread = new CatmullRomCurve3([root, root.clone().add(v(0.006, 0.004, 0.02)), root.clone().add(v(-0.004, 0.003, 0.04))]);
      r.add(placeAlong(taperTube(thread, 4, 3, () => 0.0035), at, n, v(0, -1, 0)), bone, { color: C.yellow });
    }
  };
  {
    const at = torsoPoint(1.33, 0.5, 0.004);
    tear("tearChest", at, v(Math.sin(0.5), 0.1, Math.cos(0.5) * TORSO_Z).normalize(), 0.085, 0.2, 1);
    tear("tearHip", v(0.162, 0.8, 0.025), v(1, 0, 0.3).normalize(), 0.058, 0.075, 2);
    tear("tearKnee", v(0.105, 0.55, 0.09), v(0.2, 0.05, 1).normalize(), 0.046, 0.06, 3);
  }
  // Dizzy stars.
  const star = starGeometry(0.07);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    const p = HALO_AT.clone().add(v(Math.sin(a) * STAR_RING, 0, Math.cos(a) * STAR_RING));
    r.add(star.clone().translate(p.x, p.y, p.z), `star${i}`, { color: C.star });
  }
  // Dust puffs for the crash-landing.
  for (let i = 0; i < DUST; i++) {
    const at = v((i - 2) * 0.45, 0.08, 0);
    const puff = new PartBuilder();
    for (const [dx, dy, dz, size] of [
      [0.02, 0, 0, 0.13],
      [-0.09, 0.02, -0.03, 0.1],
    ] as const) {
      puff.add(paintGradient(blobGeometry({ detail: 1, seed: 120 + i * 3 + dx * 10, roughness: 0.22 }), C.dustDark, C.dust).applyMatrix4(new Matrix4().compose(at.clone().add(v(dx, dy, dz)), new Quaternion(), v(size, size * 0.85, size))));
    }
    r.add(puff.build(), `dust${i}`);
  }

  // --- Loose pieces ---------------------------------------------------------------------------------------
  const pieces = {} as Record<LooseKey, BufferGeometry>;
  for (const key of LOOSE_KEYS) {
    const pivot = r.pivot(key);
    pieces[key] = loose.get(key)!.build().translate(-pivot.x, -pivot.y, -pivot.z);
  }
  // A scrap of torn unitard (double-sided, striped).
  const scrapG = raggedPatch(0.045, 1, 5, 14);
  const tmp = new Color();
  paint(scrapG, (p, out) => out.copy(unitard(v(0, p.x * 1.4 + 0.5, 0), tmp)));
  const scrap = new PartBuilder().add(scrapG).build();
  const rig = r.build();
  return { rig, loose: pieces, scrap, probes: groundProbes(rig) };
}

// --- Model ---------------------------------------------------------------------------------

let assets: AcrobatAssets | null = null;
let looseMaterial: MeshToonMaterial | null = null;

const BLINK_TIME = 0.15;
const WHITE = new Color(0xffffff);
/** Colour multiplier he fades towards as he is worn down (dusty, washed out). */
const WORN_TINT = new Color(0xcfc6b8);
/** Health fractions at which things give up. */
const LOSE_AT = {
  hat: 0.78,
  tearChest: 0.62,
  stacheL: 0.48,
  tearHip: 0.42,
  pomL: 0.3,
  tearKnee: 0.22,
} as const;
type Fidget = "none" | "bow" | "twirl" | "cartwheel" | "juggle";
const FIDGET_LENGTH: Record<Fidget, number> = { none: 0, bow: 1.5, twirl: 1.35, cartwheel: 1.7, juggle: 2.1 };
/** Seconds after `vault()` when his feet leave the lawn, and how high the spring has lifted him by takeoff. */
const PUSH_OFF = 0.36;
const SPRING_UP = 0.45;
/** How far the pointed toes of the launch pose lift him. */
const TIPTOE = 0.12;
/** The leap: crouch and spring, fly, then crash-land and pick himself up. */
const VAULT_TIMING = { takeoff: 0.42, air: 0.9, recover: 2.1 } as const;
const RECOVER = VAULT_TIMING.recover;

/** Something knocked loose, tumbling to the lawn. */
interface Debris {
  /** What it is, for `onDrop` ("hat", "pompom", "scrap"). */
  key: string;
  mesh: Mesh;
  velocity: Vector3;
  spin: Vector3;
  floor: number;
  age: number;
  bounced: boolean;
  /** Seconds before it shrinks away. */
  life: number;
  scale: number;
  /** Orientation it settles into once it has landed (null: wherever it stops). */
  rest: Quaternion | null;
  /** Flutters down like cloth instead of dropping like a stone. */
  flutter: boolean;
}

/**
 * Arm pose, authored for the left arm (the right is mirrored). The upper arm
 * turns in "ZXY" order: twist about its own length, then swing forward (-) or
 * back (+), then raise out to the side (+).
 */
type Arm = [twist: number, swing: number, raise: number, elbow: number, roll: number, wristX: number, wristZ: number, fist: number];
/** Leg pose, authored for the left leg: thigh swing (- forward), spread (+ out), knee bend, ankle (+ toe down). */
type Leg = [x: number, z: number, knee: number, ankle: number];

function mixArm(a: Arm, twist: number, swing: number, raise: number, elbow: number, roll: number, wristX: number, wristZ: number, fist: number, k: number): void {
  if (k <= 0) return;
  a[0] += (twist - a[0]) * k;
  a[1] += (swing - a[1]) * k;
  a[2] += (raise - a[2]) * k;
  a[3] += (elbow - a[3]) * k;
  a[4] += (roll - a[4]) * k;
  a[5] += (wristX - a[5]) * k;
  a[6] += (wristZ - a[6]) * k;
  a[7] += (fist - a[7]) * k;
}

function mixArmTo(a: Arm, p: Readonly<Arm>, k: number): void {
  mixArm(a, p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], k);
}

function mixLeg(l: Leg, x: number, z: number, knee: number, ankle: number, k: number): void {
  if (k <= 0) return;
  l[0] += (x - l[0]) * k;
  l[1] += (z - l[1]) * k;
  l[2] += (knee - l[2]) * k;
  l[3] += (ankle - l[3]) * k;
}

// Signature arm poses (left arm; mirrored for the right).
/** Hand on hip, elbow out. */
const AKIMBO: Arm = [-1.6, 0.15, 0.8, -1.5, 0, 0.6, 0, 0.45];
/** "Ta-da!": flung up and out, fingers splayed. */
const TADA: Arm = [0, -0.25, 2.45, -0.12, 0, -0.45, 0, -0.35];
/** Pinching the moustache tip to twirl it. */
const TWIRL: Arm = [1.2, -0.8, 1.8, -1.7, 0, 0.6, 0, 0.6];
/** Patting the dust off his chest (reaching across). */
const PAT: Arm = [-1.2, -0.2, 0.45, -2.0, 0, 0.6, 0, -0.1];
/** Presenting the dish, palm up. */
const PRESENT: Arm = [-0.3, -0.85, 0.5, -0.5, 1.3, -0.35, 0, -0.15];

const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _m = new Matrix4();
const _q2 = new Quaternion();
const _inv = new Matrix4();

/** Everything the leap pose needs, worked out once per frame. */
interface LeapPose {
  hup: number;
  crouch: number;
  launch: number;
  tuck: number;
  split: number;
  uhoh: number;
  flail: number;
  splat: number;
  lie: number;
  knees: number;
  push: number;
  /** How far up he has pushed himself (0 flat → 1 arms straight). */
  rise: number;
  /** The left leg swinging forward to plant its foot. */
  step: number;
  kneel: number;
  woozy: number;
  dust: number;
  twirl: number;
  stars: number;
  air: number;
  /** Centre-of-gravity height (absolute), forward offset and flip angle. */
  y: number;
  z: number;
  spin: number;
  /** Seconds since takeoff / since the belly-flop (-1 before). */
  sinceTakeoff: number;
  sinceSplat: number;
  /**
   * The same phases as limb-pose weights. Limb poses are blended one over the next, so each
   * holds until the next has fully taken over and the standing pose never leaks through.
   */
  hHup: number;
  hCrouch: number;
  hLaunch: number;
  hTuck: number;
  hSplit: number;
  hUhoh: number;
  hFlail: number;
  hSplat: number;
  hPush: number;
  hKneel: number;
  hWoozy: number;
  hDust: number;
}

export class AcrobatModel extends EnemyModelBase {
  private readonly bones: Readonly<Record<string, Bone>>;
  private readonly springs: Record<"head" | "stacheL" | "stacheR" | "stacheTipL" | "stacheTipR" | "kissCurl" | "tassel" | "sash" | "toeL" | "toeR" | "curlL" | "curlR", SpringJoint>;
  private readonly material: MeshToonMaterial;
  private readonly hipsY: number;
  private readonly restPos: Record<"browL" | "browR", Vector3>;
  private readonly lp: LeapPose = {
    hup: 0, crouch: 0, launch: 0, tuck: 0, split: 0, uhoh: 0, flail: 0, splat: 0, lie: 0, knees: 0, push: 0, rise: 0, step: 0, kneel: 0, woozy: 0, dust: 0, twirl: 0, stars: 0, air: 0,
    y: COG_Y, z: 0, spin: 0, sinceTakeoff: -1, sinceSplat: -1,
    hHup: 0, hCrouch: 0, hLaunch: 0, hTuck: 0, hSplit: 0, hUhoh: 0, hFlail: 0, hSplat: 0, hPush: 0, hKneel: 0, hWoozy: 0, hDust: 0,
  };
  private readonly look = new Vector2();
  private readonly lookTarget = new Vector2();
  private nextLook = 1.2;
  private yaw = 0;
  private yawTarget = 0;
  private nextBlink = 1 + Math.random() * 3;
  private blinkT = -1;
  private fidget: Fidget = "none";
  private fidgetT = 0;
  private nextFidget = 2 + Math.random() * 3;
  private lastBite = -1;
  private settling = false;
  private readonly lost = new Set<string>();
  private readonly grown: Record<"tearChest" | "tearHip" | "tearKnee" | "halo", number> = { tearChest: 0, tearHip: 0, tearKnee: 0, halo: 0 };
  private readonly debris: Debris[] = [];
  private readonly arms: [Arm, Arm] = [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]];
  /** Left/right limb bones and the effect bones, looked up once (no per-frame string keys). */
  private readonly limb: Record<"thigh" | "shin" | "foot" | "upperArm" | "forearm" | "hand" | "fingers", [Bone, Bone]>;
  private readonly dustBones: Bone[];
  private readonly probes: { bone: Bone; points: Float32Array }[];
  private readonly starBones: Bone[];
  private readonly legs: [Leg, Leg] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  // The leap.
  private leapT = -1;
  private leapW = 0;
  private prevLeap = -1;
  private stagW = 0;
  private unstuck = 0;
  private uncurl = 0;
  // Where his body was when he was defeated (to fall from there, mid-air or not).
  private readonly cur = { y: COG_Y, z: 0, spin: 0 };
  private readonly fromDeath = { y: COG_Y, z: 0, spin: 0, target: 0, land: 0.38, tumble: false, faceDown: false };
  private landed = false;
  /** Seconds since the last crash (belly-flop or defeat), for the squash and dust; -1 for none. */
  private crashT = -1;
  private crashFaceDown = true;
  private crashZ = 0;

  constructor() {
    super();
    this.strideLength = 1.25;
    this.biteImpact = 0.32;
    this.biteDuration = 0.95;
    this.deathDuration = 2.6;
    this.footSpread = 0.1;
    this.vaultTiming = VAULT_TIMING;
    assets ??= buildRig();
    // Each Acrobat has his own material so he can flash and fade alone (same shader program).
    this.material = cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    const rig = instantiateRig(assets.rig, this.material);
    rig.mesh.name = "acrobat";
    rig.mesh.castShadow = true;
    rig.mesh.receiveShadow = true;
    this.root.name = "the-acrobat";
    this.body.add(rig.mesh);
    this.bones = rig.bones;
    const b = this.bones;
    this.hipsY = b.hips!.position.y;
    this.restPos = { browL: b.browL!.position.clone(), browR: b.browR!.position.clone() };
    // Cartoon proportions: a big expressive head and big showman's hands on a wiry body.
    b.head!.scale.setScalar(HEAD_SCALE);
    b.handL!.scale.setScalar(HAND_SCALE);
    b.handR!.scale.setScalar(HAND_SCALE);
    b.upperArmL!.rotation.order = "ZXY";
    b.upperArmR!.rotation.order = "ZXY";
    this.springs = {
      head: new SpringJoint(b.head!, 70, 7),
      stacheL: new SpringJoint(b.stacheL!, 60, 4),
      stacheR: new SpringJoint(b.stacheR!, 60, 4),
      stacheTipL: new SpringJoint(b.stacheTipL!, 55, 3.5),
      stacheTipR: new SpringJoint(b.stacheTipR!, 55, 3.5),
      kissCurl: new SpringJoint(b.kissCurl!, 70, 3),
      tassel: new SpringJoint(b.tassel!, 32, 2.4),
      sash: new SpringJoint(b.sash!, 38, 3),
      toeL: new SpringJoint(b.toeL!, 70, 4),
      toeR: new SpringJoint(b.toeR!, 70, 4),
      curlL: new SpringJoint(b.curlL!, 48, 2.8),
      curlR: new SpringJoint(b.curlR!, 48, 2.8),
    };
    const pair = (name: string): [Bone, Bone] => [b[`${name}L`]!, b[`${name}R`]!];
    this.limb = {
      thigh: pair("thigh"), shin: pair("shin"), foot: pair("foot"),
      upperArm: pair("upperArm"), forearm: pair("forearm"), hand: pair("hand"), fingers: pair("fingers"),
    };
    this.probes = assets.probes.map((probe) => ({ bone: b[probe.bone]!, points: probe.points }));
    this.dustBones = Array.from({ length: DUST }, (_, i) => b[`dust${i}`]!);
    this.starBones = Array.from({ length: 3 }, (_, i) => b[`star${i}`]!);
    for (const k of ["tearChest", "tearHip", "tearKnee", "halo"]) b[k]!.scale.setScalar(1e-4);
    for (const bone of this.dustBones) bone.scale.setScalar(1e-4);
  }

  /** How far his lowest point (head, hand, knee or shoe) has sunk below the lawn (model units; 0 if none). */
  private sunk(): number {
    this.root.updateMatrixWorld(true);
    _inv.copy(this.root.matrixWorld).invert();
    let low = 0;
    for (const probe of this.probes) {
      const e = _m.multiplyMatrices(_inv, probe.bone.matrixWorld).elements;
      const pts = probe.points;
      for (let i = 0; i < pts.length; i += 3) {
        const y = e[1]! * pts[i]! + e[5]! * pts[i + 1]! + e[9]! * pts[i + 2]! + e[13]!;
        if (y < low) low = y;
      }
    }
    return -low;
  }

  /** Grows a hidden extra (tear, stars) in or out of existence. */
  private grow(key: keyof AcrobatModel["grown"], target: number, rate: number, dt: number): void {
    this.grown[key] = damp(this.grown[key], target, rate, dt);
    this.bones[key]!.scale.setScalar(Math.max(1e-4, this.grown[key]));
  }

  /** Accessories and costume pieces lost so far ("hat", "pomL", "stacheL", tears). */
  get lostPieces(): readonly string[] {
    return [...this.lost];
  }

  dispose(): void {
    this.root.removeFromParent();
    const mesh = this.body.children[0] as { skeleton?: { dispose(): void } } | undefined;
    mesh?.skeleton?.dispose();
    for (const piece of this.debris) piece.mesh.removeFromParent();
    this.debris.length = 0;
    this.material.dispose();
  }

  /** A still pose: settling never starts (or freezes halfway through) a blink or a fidget. */
  override settle(gaitPhase?: number): void {
    const blink = this.nextBlink;
    const fidget = this.nextFidget;
    this.blinkT = -1;
    this.fidget = "none";
    this.nextBlink = this.nextFidget = Number.POSITIVE_INFINITY;
    // A fixed, confident glance towards the audience.
    this.yaw = this.yawTarget = 0.28;
    this.lookTarget.set(0.12, 0.02);
    this.look.copy(this.lookTarget);
    for (const spring of Object.values(this.springs)) spring.reset();
    this.leapT = this.prevLeap = -1;
    this.leapW = 0;
    this.stagW = 0;
    this.crashT = -1;
    // Hidden effects back where they started (they keep their last place while hidden).
    this.grown.halo = 0;
    this.bones.halo!.position.copy(HALO_AT);
    for (let i = 0; i < DUST; i++) this.dustBones[i]!.position.set((i - 2) * 0.45, 0.08, 0);
    this.unstuck = this.lost.has("stacheL") ? 1 : 0;
    this.uncurl = this.lost.has("pomL") ? 1 : 0;
    this.settling = true;
    super.settle(gaitPhase);
    this.settling = false;
    this.nextBlink = blink;
    this.nextFidget = fidget;
  }

  protected override footfall(foot: 0 | 1, stomp = false): void {
    // The big shoes flap down and their curly toes boing.
    if (!this.settling) {
      const s = foot === 0 ? this.springs.curlL : this.springs.curlR;
      s.kick(stomp ? 9 : 5, (Math.random() * 2 - 1) * 2);
      (foot === 0 ? this.springs.toeL : this.springs.toeR).kick(stomp ? 5 : 3, 0);
    }
    super.footfall(foot, stomp);
  }

  protected override onHit(): void {
    const rnd = () => Math.random() * 2 - 1;
    this.springs.head.kick(-5, rnd() * 3);
    this.springs.stacheL.kick(-4, 4);
    this.springs.stacheR.kick(-4, -4);
    this.springs.stacheTipL.kick(-6, 3);
    this.springs.stacheTipR.kick(-6, -3);
    this.springs.tassel.kick(-6, rnd() * 6);
    this.springs.kissCurl.kick(-6, rnd() * 4);
    this.springs.sash.kick(-3, rnd() * 3);
    this.blinkT = 0;
  }

  protected override onHealthChanged(now: number, before: number): void {
    for (const [key, threshold] of Object.entries(LOSE_AT)) {
      if (before > threshold && now <= threshold) this.lose(key);
    }
  }

  protected override onVault(): void {
    this.fidget = "none";
    this.prevLeap = -1;
  }

  protected override onKnockback(): void {
    this.fidget = "none";
    this.springs.head.kick(-2.5, 3);
    this.springs.tassel.kick(-8, 4);
    this.springs.stacheTipL.kick(-6, 4);
    this.springs.stacheTipR.kick(-6, -4);
  }

  protected override onDie(): void {
    this.landed = false;
    this.fidget = "none";
    // Fall from wherever the body is: standing, mid-somersault or flat on the lawn.
    const D = this.fromDeath;
    D.y = this.cur.y;
    D.z = this.cur.z;
    D.spin = this.cur.spin;
    D.tumble = this.cur.y > COG_Y + 0.2 || this.cur.y < COG_Y - 0.4 || Math.abs(this.cur.spin) > 0.55;
    if (D.tumble) {
      // Land on whichever side is nearer: flat on his back (spin -π/2) or on his belly (+π/2).
      const k = Math.round((D.spin - Math.PI / 2) / Math.PI);
      D.target = Math.PI / 2 + k * Math.PI;
      D.faceDown = ((k % 2) + 2) % 2 === 0;
      const drop = Math.max(0, D.y - LIE_Y);
      D.land = Math.min(0.32, Math.max(0.05, Math.sqrt((2 * drop) / 14) / this.deathDuration));
    } else {
      D.target = -Math.PI / 2;
      D.faceDown = false;
      D.land = 0.38;
    }
  }

  private lose(key: string): void {
    if (this.lost.has(key)) return;
    this.lost.add(key);
    if (key === "hat" || key === "pomL") this.shedPiece(key);
    else if (key.startsWith("tear")) this.tearScrap(key);
    else if (key === "stacheL") {
      this.springs.stacheL.kick(-10, 8);
      this.springs.stacheTipL.kick(-8, 6);
    }
  }

  /** Where debris lives: the enemy's parent (the lawn) when it has one, else his own root. */
  private debrisWorld() {
    return this.root.parent ?? this.root;
  }

  private spawnDebris(key: string, mesh: Mesh, from: Matrix4, velocity: Vector3, spin: Vector3, life: number, rest: Quaternion | null, restDrop: number, flutter = false): void {
    const world = this.debrisWorld();
    this.root.updateMatrixWorld(true);
    _m.copy(from).premultiply(new Matrix4().copy(world.matrixWorld).invert());
    _m.decompose(_p, _q, _s);
    mesh.position.copy(_p);
    mesh.quaternion.copy(_q);
    mesh.scale.copy(_s);
    mesh.castShadow = true;
    world.add(mesh);
    const ground = world === this.root ? 0 : this.root.position.y;
    this.debris.push({ key, mesh, velocity, spin, floor: ground + restDrop * _s.x, age: 0, bounced: false, life, scale: _s.x, rest, flutter });
  }

  /** Directions in the lawn's frame: "back" is away from where he is heading. */
  private backAndSide(): [Vector3, Vector3] {
    const world = this.debrisWorld();
    const back = v(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(_q2)).applyQuaternion(world.getWorldQuaternion(new Quaternion()).invert());
    back.y = 0;
    back.normalize();
    return [back, v(-back.z, 0, back.x)];
  }

  /** Knocks a piece loose: it vanishes from him and tumbles to the ground. */
  private shedPiece(key: LooseKey): void {
    if (!assets) return;
    const bone = this.bones[key]!;
    looseMaterial ??= cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    const mesh = new Mesh(assets.loose[key], looseMaterial);
    mesh.name = `lost-${key}`;
    this.root.updateMatrixWorld(true);
    const from = bone.matrixWorld.clone();
    bone.scale.setScalar(1e-4);
    const [back, side] = this.backAndSide();
    const rnd = () => Math.random() * 2 - 1;
    const yaw = Math.random() * Math.PI * 2;
    const restDrop = (rest: Quaternion) => {
      const g = assets!.loose[key].clone().applyQuaternion(rest);
      g.computeBoundingBox();
      const drop = -g.boundingBox!.min.y;
      g.dispose();
      return drop;
    };
    if (key === "hat") {
      // Pops up off his head, spinning, and lands the right way up on the lawn.
      const rest = new Quaternion().setFromAxisAngle(v(0, 1, 0), yaw);
      const vel = back.clone().multiplyScalar(1.1 + Math.random() * 0.4).addScaledVector(side, rnd() * 0.5).add(v(0, 3.6 + Math.random() * 0.5, 0));
      this.spawnDebris("hat", mesh, from, vel, v(-6 - Math.random() * 3, rnd() * 9, rnd() * 3), 3.2, rest, restDrop(rest));
    } else {
      const rest = new Quaternion().setFromAxisAngle(v(0, 1, 0), yaw);
      const vel = back.clone().multiplyScalar(0.7).addScaledVector(side, 0.5 + Math.random() * 0.5).add(v(0, 2.6, 0));
      this.spawnDebris("pompom", mesh, from, vel, v(rnd() * 8, rnd() * 8, rnd() * 8), 2.4, rest, restDrop(rest));
    }
  }

  /** A scrap of unitard tears off and flutters down. */
  private tearScrap(key: string): void {
    if (!assets) return;
    looseMaterial ??= cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    this.root.updateMatrixWorld(true);
    const bone = this.bones[key]!;
    const mesh = new Mesh(assets.scrap, looseMaterial);
    mesh.name = "lost-scrap";
    const from = bone.matrixWorld.clone();
    const [back, side] = this.backAndSide();
    const vel = back.clone().multiplyScalar(0.6).addScaledVector(side, (Math.random() * 2 - 1) * 0.8).add(v(0, 0.7 + Math.random() * 0.4, 0));
    this.spawnDebris("scrap", mesh, from, vel, v(Math.random() * 7, Math.random() * 7, Math.random() * 7), 3.2, new Quaternion().setFromEuler(new Euler(0, Math.random() * TAU, 0)), 0.01, true);
  }

  private updateDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.age += dt;
      const resting = d.bounced && d.velocity.lengthSq() < 0.05;
      if (!resting) {
        d.velocity.y -= (d.flutter ? 3.2 : 9.5) * dt;
        if (d.flutter) {
          // Cloth: air drag and a side-to-side sway.
          d.velocity.y = Math.max(d.velocity.y, -1.5);
          d.mesh.position.x += Math.sin(d.age * 7) * 0.25 * dt;
        }
        d.mesh.position.addScaledVector(d.velocity, dt);
        if (!d.bounced || !d.rest) {
          d.mesh.rotation.x += d.spin.x * dt;
          d.mesh.rotation.y += d.spin.y * dt;
          d.mesh.rotation.z += d.spin.z * dt;
        }
        if (d.mesh.position.y < d.floor) {
          d.mesh.position.y = d.floor;
          if (!d.bounced) {
            d.bounced = true;
            // First touchdown on the lawn.
            this.onDrop?.(d.key, d.mesh.getWorldPosition(new Vector3()));
            d.velocity.set(d.velocity.x * 0.35, d.flutter ? 0 : Math.abs(d.velocity.y) * 0.3, d.velocity.z * 0.35);
            d.spin.multiplyScalar(0.3);
          } else {
            d.velocity.set(0, 0, 0);
          }
        }
      }
      if (d.bounced && d.rest) d.mesh.quaternion.slerp(d.rest, 1 - Math.exp(-9 * dt));
      // Lie on the lawn for a while, then shrink away.
      const fade = window01(d.age, d.life - 0.5, 0.5);
      if (fade > 0) d.mesh.scale.setScalar(Math.max(1e-3, (1 - fade) * d.scale));
      if (fade >= 1) {
        d.mesh.removeFromParent();
        this.debris.splice(i, 1);
      }
    }
  }

  override update(dt: number, elapsed: number, distance: number): void {
    super.update(dt, elapsed, distance);
    this.updateDebris(dt);
  }

  /** Works out the leap pose `vt` seconds after `vault()` (all zeros when not leaping). */
  private leapPose(vt: number, vH: number): LeapPose {
    const L = this.lp;
    const TO = VAULT_TIMING.takeoff;
    const AIR = VAULT_TIMING.air;
    const on = vt >= 0 ? 1 : 0;
    const uu = on ? (vt - TO) / AIR : -1;
    const rr = on ? vt - TO - AIR : -10;
    L.hup = on * bump(vt, 0, 0.05, 0.1, 0.17);
    L.crouch = on * bump(vt, 0.1, 0.2, TO - 0.17, TO - 0.06);
    L.launch = on * bump(vt, TO - 0.16, TO - 0.07, TO + 0.06 * AIR, TO + 0.16 * AIR);
    L.tuck = on * bump(uu, 0.07, 0.16, 0.5, 0.58);
    L.split = on * bump(uu, 0.52, 0.6, 0.68, 0.76);
    L.uhoh = on * bump(uu, 0.66, 0.71, 0.79, 0.84);
    L.flail = on * bump(uu, 0.78, 0.83, 0.92, 0.99);
    L.splat = on * smoothstep(0.9, 1.0, uu) * (1 - smoothstep(0.82, 1.08, rr));
    L.lie = on * (rr >= 0 ? 1 : 0) * (1 - smoothstep(0.82, 1.08, rr));
    // Face down, his lower legs flop up behind him (the big shoes in the air), then kick feebly.
    L.knees = rr >= 0 ? 1.25 + 0.35 * (1 - smoothstep(0.1, 0.42, rr)) + 0.35 * bump(rr, 0.52, 0.58, 0.62, 0.72) : 1.6;
    L.push = on * bump(rr, 0.82, 1.0, 1.1, 1.28);
    L.rise = smoothstep(0.88, 1.12, rr);
    L.step = on * bump(rr, 1.08, 1.17, 1.19, 1.3);
    L.kneel = on * bump(rr, 1.12, 1.28, 1.36, 1.56);
    L.woozy = on * bump(rr, 1.36, 1.54, 1.62, 1.74);
    L.dust = on * bump(rr, 1.6, 1.68, 1.8, 1.88);
    L.twirl = on * bump(rr, 1.8, 1.88, 2.0, RECOVER);
    L.stars = on * smoothstep(0.02, 0.12, rr) * (1 - smoothstep(1.2, 1.5, rr));
    L.air = on * (uu > 0 && uu < 1 ? 1 : 0);
    L.sinceTakeoff = on && vt >= PUSH_OFF ? vt - PUSH_OFF : -1;
    L.sinceSplat = on && rr >= 0 ? rr : -1;
    L.hHup = on * hold(vt, 0, 0.05, 0.2);
    L.hCrouch = on * hold(vt, 0.1, 0.2, TO - 0.07);
    L.hLaunch = on * hold(vt, TO - 0.16, TO - 0.07, TO + 0.16 * AIR);
    L.hTuck = on * hold(uu, 0.07, 0.16, 0.6);
    L.hSplit = on * hold(uu, 0.52, 0.6, 0.71);
    L.hUhoh = on * hold(uu, 0.66, 0.71, 0.83);
    L.hFlail = on * hold(uu, 0.78, 0.83, 1);
    L.hSplat = on * (uu < 1 ? smoothstep(0.9, 1.0, uu) : rr < 1.0 ? 1 : 0);
    L.hPush = on * hold(rr, 0.82, 1.0, 1.28);
    L.hKneel = on * hold(rr, 1.12, 1.28, 1.54);
    L.hWoozy = on * hold(rr, 1.36, 1.54, 1.68);
    L.hDust = on * hold(rr, 1.6, 1.68, 1.88);
    if (!on) {
      L.y = COG_Y;
      L.z = 0;
      L.spin = 0;
      return L;
    }
    // Height of the centre of gravity: he springs straight up off the spot (the game holds him
    // still until takeoff), soars to the top fast so he is clear before he reaches the plant,
    // hangs there over it, then plummets.
    const apex = Math.max(COG_Y + 1.1, vH + 1.15);
    const y0 = COG_Y + SPRING_UP;
    let y: number;
    if (vt < TO) {
      // (On tiptoe at the push-off the long shoes point down: the launch pose lifts him clear.)
      const k = window01(vt, PUSH_OFF - 0.05, TO - PUSH_OFF + 0.05);
      y = COG_Y - 0.3 * L.crouch + 0.07 * L.hup + TIPTOE * L.launch + (SPRING_UP - TIPTOE) * Math.pow(k, 1.6);
    } else if (uu < 1) {
      if (uu < 0.36) {
        const k = uu / 0.36;
        y = y0 + (apex - y0) * (1 - (1 - k) * (1 - k));
      } else if (uu < 0.78) y = apex + 0.07 * Math.sin((Math.PI * (uu - 0.36)) / 0.42);
      else {
        const k = (uu - 0.78) / 0.22;
        y = apex + (LIE_Y - apex) * k * k;
      }
    } else {
      // One bounce off his belly, then he pushes up, kneels and stands.
      y = LIE_Y + (rr < 0.3 ? 0.15 * Math.sin((Math.PI * rr) / 0.3) : 0);
      y += (0.44 - LIE_Y) * smoothstep(0.85, 1.12, rr);
      y += (0.62 - 0.44) * smoothstep(1.1, 1.3, rr);
      y += (COG_Y - 0.62) * smoothstep(1.38, 1.6, rr);
      // Hup! He hops his left foot forward under him, and springs up onto his feet: his
      // hips are too low to swing those enormous shoes through any other way.
      y += 0.42 * bump(rr, 1.1, 1.18, 1.21, 1.28) + 0.4 * bump(rr, 1.38, 1.45, 1.48, 1.58);
    }
    // Flip: a forward somersault, upright for the split, then a topple onto his belly.
    let spin: number;
    if (vt < TO) spin = 0;
    else if (uu < 1) {
      // Leaning into the leap, then the somersault, tucked, high over the plant.
      if (uu < 0.14) spin = 0.25 * (uu / 0.14);
      else if (uu < 0.58) spin = 0.25 + (TAU - 0.25) * easeInOutSine((uu - 0.14) / 0.44);
      else if (uu < 0.78) spin = TAU;
      else spin = TAU + (Math.PI / 2) * Math.pow((uu - 0.78) / 0.22, 1.5);
    } else {
      spin = TAU + Math.PI / 2;
      spin -= (Math.PI / 2 - 0.9) * smoothstep(0.85, 1.12, rr);
      spin -= (0.9 - 0.15) * smoothstep(1.1, 1.3, rr);
      spin -= 0.15 * smoothstep(1.38, 1.6, rr);
    }
    L.y = y;
    L.spin = Math.atan2(Math.sin(spin), Math.cos(spin));
    L.z = vt < TO ? -0.05 * L.crouch : uu < 1 ? LAND_Z * smoothstep(0.55, 1.0, uu) : LAND_Z * (1 - smoothstep(0.85, 1.6, rr));
    return L;
  }

  protected pose(f: EnemyFrame): void {
    const b = this.bones;
    const dt = f.dt;
    const t = f.time;
    const m = f.motion;
    const w = f.walk;
    const e = f.emerge;
    const fl = f.flinch;
    const wear = f.wear;
    const d = f.death;
    const gulp = f.swallowed;
    const ko = d > 0 && !gulp ? 1 : 0;
    const dying = d > 0 ? 1 : 0;
    const g = f.gait;
    const s = Math.sin(g);
    const c = Math.cos(g);

    // --- The leap -----------------------------------------------------------------------------
    if (f.vault >= 0) {
      this.leapT = f.vault;
      this.leapW = 1;
    } else if (dying) this.leapW = damp(this.leapW, 0, 9, dt);
    else {
      this.leapT = -1;
      this.leapW = 0;
    }
    const L = this.leapPose(this.leapT, f.vaultHeight);
    const lw = this.leapW;
    const leaping = lw > 0 ? 1 : 0;
    // Events: push-off and the belly-flop.
    if (!this.settling && f.vault >= 0) {
      const TO = VAULT_TIMING.takeoff;
      const SPLAT = TO + VAULT_TIMING.air;
      if (this.prevLeap < PUSH_OFF && f.vault >= PUSH_OFF) {
        this.footfall(0);
        this.footfall(1);
        this.springs.tassel.kick(6, 0);
      }
      if (this.prevLeap < SPLAT && f.vault >= SPLAT) {
        this.crashT = 0;
        this.crashFaceDown = true;
        this.crashZ = LAND_Z;
        this.footfall(0, true);
        this.springs.head.kick(6, 3);
        this.springs.stacheL.kick(8, 6);
        this.springs.stacheR.kick(8, -6);
        this.springs.stacheTipL.kick(9, 4);
        this.springs.stacheTipR.kick(9, -4);
        this.springs.tassel.kick(9, 5);
        this.springs.curlL.kick(-10, 3);
        this.springs.curlR.kick(-10, -3);
        this.springs.kissCurl.kick(8, 3);
      }
      this.prevLeap = f.vault;
    }
    if (this.crashT >= 0 && !this.settling) this.crashT += dt;
    const air = L.air * lw;

    // --- Knockback: reel back, then stand there dazed ---------------------------------------------
    const stg = f.stagger > 0 && f.staggerTime > 0 ? 1 - f.stagger / f.staggerTime : -1;
    this.stagW = damp(this.stagW, f.stagger > 0 && !dying ? 1 : 0, f.stagger > 0 ? 16 : 5, dt);
    const reel = this.stagW * (stg >= 0 ? 1 - smoothstep(0.12, 0.4, stg) : 0);
    const daze = this.stagW - reel;

    // --- Defeat ---------------------------------------------------------------------------------
    const D = this.fromDeath;
    let deathY = COG_Y;
    let deathZ = 0;
    let deathSpin = 0;
    let bow = 0;
    let wobble = 0;
    let fall = 0;
    let after = 0;
    let legsUp = 0;
    let bellyDown = 0;
    let sinkP = 0;
    let gulpW = 0;
    if (gulp && d > 0) {
      // Swallowed whole: straighten up fast from wherever he was, and flail.
      gulpW = smoothstep(0, 0.06, d);
      const back = 1 - smoothstep(0, 0.1, d);
      deathY = COG_Y + (D.y - COG_Y) * back;
      deathZ = D.z * back;
      deathSpin = D.spin * back;
    } else if (ko) {
      const land = D.land;
      if (D.tumble) {
        const p = Math.min(1, d / land);
        deathY = D.y + (LIE_Y - D.y) * p * p;
        deathSpin = D.spin + (D.target - D.spin) * easeInOutSine(p);
        deathZ = D.z * (1 - p);
        fall = p;
      } else {
        bow = bump(d, 0, 0.07, 0.13, 0.19);
        wobble = bump(d, 0.13, 0.18, 0.22, 0.26);
        const fp = window01(d, 0.23, land - 0.23);
        fall = fp * fp;
        deathY = COG_Y + (LIE_Y - COG_Y) * fall;
        deathSpin = -Math.PI / 2 * fall;
      }
      after = d >= land ? 1 : 0;
      legsUp = D.faceDown ? 0 : fall;
      bellyDown = D.faceDown ? fall : 0;
      sinkP = easeInOutSine(window01(d, 0.66, 0.34));
      if (after && !this.landed) {
        this.landed = true;
        this.crashT = 0;
        this.crashFaceDown = D.faceDown;
        this.crashZ = deathZ;
        this.springs.head.kick(-6, 4);
        this.springs.stacheTipL.kick(-8, 5);
        this.springs.stacheTipR.kick(-8, -5);
        this.springs.curlL.kick(-8, 2);
        this.springs.curlR.kick(-8, -2);
        this.onDefeatLanded?.(this.root.getWorldPosition(new Vector3()));
      }
    }
    const bounce = after ? Math.sin(window01(d, D.land, 0.12) * Math.PI) * 0.09 * (1 - sinkP) : 0;

    // --- Eating -------------------------------------------------------------------------------
    const E = f.eat * (1 - dying);
    const bt = f.biteTime;
    const windup = bt < 0 ? 0 : bump(bt, 0, 0.1, 0.16, 0.24);
    const open = bt < 0 ? 0 : smoothstep(0.04, 0.26, bt) * (1 - smoothstep(0.29, 0.33, bt));
    const lunge = bt < 0 ? 0 : smoothstep(0.16, 0.3, bt) * (1 - smoothstep(0.42, 0.78, bt));
    const chew = bt > 0.33 ? Math.abs(Math.sin((bt - 0.33) * Math.PI * 5)) * 0.16 * Math.max(0, 1 - (bt - 0.33) / 0.4) : 0;
    const savour = bt > 0.33 && bt < 0.7 ? Math.sin((bt - 0.33) * 24) * 0.08 * (1 - (bt - 0.33) / 0.37) : 0;
    const flourish = bt < 0 ? 0 : bump(bt, 0.58, 0.68, 0.84, 0.95);
    if (this.lastBite >= 0 && this.lastBite < this.biteImpact && bt >= this.biteImpact) {
      this.springs.head.kick(3, 0);
      this.springs.stacheL.kick(5, 2);
      this.springs.stacheR.kick(5, -2);
      this.springs.tassel.kick(5, 2);
    }
    this.lastBite = bt;

    // --- Fidgets: a bow, a moustache twirl, a cartwheel feint, imaginary juggling ----------------------
    const calm = f.phase === "walking" && !dying && !leaping && this.stagW < 0.05 && E < 0.2;
    if (calm && m > 0 && w > 0.5 && this.fidget === "none") {
      this.nextFidget -= dt * f.tempo;
      if (this.nextFidget <= 0) {
        const pick = Math.random();
        this.fidget = pick < 0.28 ? "bow" : pick < 0.56 ? "twirl" : pick < 0.78 ? "cartwheel" : "juggle";
        this.fidgetT = 0;
      }
    }
    let fBow = 0;
    let fDip = 0;
    let fTwirl = 0;
    let fCart = 0;
    let fLean = 0;
    let fShrug = 0;
    let fJuggle = 0;
    let fT = 0;
    if (this.fidget !== "none") {
      this.fidgetT += dt * f.tempo;
      fT = this.fidgetT;
      const len = FIDGET_LENGTH[this.fidget];
      const fw = bump(fT, 0, 0.2, len - 0.3, len) * (calm ? 1 : 0);
      if (this.fidget === "bow") {
        fBow = fw;
        fDip = bump(fT, 0.2, 0.5, 0.9, 1.25) * fw;
      } else if (this.fidget === "twirl") {
        fTwirl = fw;
        if (fT - dt * f.tempo < 0.5 && fT >= 0.5) this.springs.stacheTipR.kick(-6, -8);
      } else if (this.fidget === "cartwheel") {
        fCart = bump(fT, 0, 0.25, 0.95, 1.2) * fw;
        fLean = bump(fT, 0.1, 0.45, 0.7, 1.0) * fw;
        fShrug = bump(fT, 1.0, 1.15, 1.45, 1.65) * fw;
      } else fJuggle = fw;
      if (fT >= len || !calm) {
        this.fidget = "none";
        this.nextFidget = 2.5 + Math.random() * 4;
      }
    }

    // --- Legs -----------------------------------------------------------------------------------
    const [lL, lR] = this.legs;
    // Standing: feet apart, a showman's stance, a little bounce on the heels.
    const breathe = Math.sin(t * 2.1) * m;
    lL[0] = -0.02; lL[1] = 0.07; lL[2] = 0.05; lL[3] = 0;
    lR[0] = 0.03; lR[1] = 0.07; lR[2] = 0.07; lR[3] = 0;
    // The strut: knees high, toes pointed, a spring in every step.
    for (let i = 0; i < 2; i++) {
      const gi = g + (i === 0 ? 0 : Math.PI);
      const swing = Math.max(0, -Math.sin(gi));
      mixLeg(this.legs[i]!, -0.36 * Math.cos(gi) - 0.55 * Math.pow(swing, 1.3), 0.03, 0.08 + 1.2 * swing, 0.45 * swing, w);
    }
    // Eating: a fencer's stance, left foot forward.
    mixLeg(lL, -0.22, 0.1, 0.12, 0, E);
    mixLeg(lR, 0.22, 0.06, 0.08, 0, E);
    mixLeg(lL, -0.32, 0.1, 0.06, 0.3, windup * E);
    mixLeg(lR, 0.3, 0.06, 0.04, 0.45, windup * E);
    // Climbing out: legs together, straight.
    mixLeg(lL, 0, 0.02, 0.05, 0.2, e * (1 - ko));
    mixLeg(lR, 0, 0.02, 0.05, 0.2, e * (1 - ko));
    // Reeling back from a shove: the right foot steps back, knees wobble in the daze.
    mixLeg(lL, -0.35, 0.1, 0.25, 0, reel);
    mixLeg(lR, 0.45, 0.12, 0.35, 0, reel);
    mixLeg(lL, -0.05, 0.12 + 0.05 * Math.sin(t * 5), 0.25 + 0.2 * Math.sin(t * 6), 0, daze);
    mixLeg(lR, 0.05, 0.12 - 0.05 * Math.sin(t * 5), 0.25 + 0.2 * Math.sin(t * 6 + 2), 0, daze);
    // Cartwheel feint: the right leg kicks out to the side.
    mixLeg(lR, -0.1, 0.7, 0.1, 0.4, fLean);
    // Leap: hup on tiptoe, crouch, spring, tuck, split, flail, splat.
    mixLeg(lL, -0.02, 0.05, 0.05, 0.3, L.hHup * lw);
    mixLeg(lR, 0.02, 0.05, 0.05, 0.3, L.hHup * lw);
    mixLeg(lL, -0.8, 0.08, 1.55, -0.4, L.hCrouch * lw);
    mixLeg(lR, -0.8, 0.08, 1.55, -0.4, L.hCrouch * lw);
    mixLeg(lL, 0.05, 0.02, 0.02, 0.45 + 0.3 * air, L.hLaunch * lw);
    mixLeg(lR, 0.08, 0.02, 0.02, 0.45 + 0.3 * air, L.hLaunch * lw);
    mixLeg(lL, -2.25, 0.1, 2.35, 0.6, L.hTuck * lw);
    mixLeg(lR, -2.25, 0.1, 2.35, 0.6, L.hTuck * lw);
    mixLeg(lL, -1.5, 0.04, 0.03, 0.7, L.hSplit * lw);
    mixLeg(lR, 1.25, 0.04, 0.12, 0.7, L.hSplit * lw);
    mixLeg(lL, -0.7, 0.15, 0.6, 0.3, L.hUhoh * lw);
    mixLeg(lR, -0.4, 0.15, 0.9, 0.3, L.hUhoh * lw);
    const pedal = t * 19;
    mixLeg(lL, -0.75 + 0.6 * Math.sin(pedal), 0.2, 1.0 + 0.8 * Math.sin(pedal + 1.6), 0.3, L.hFlail * lw);
    mixLeg(lR, -0.75 - 0.6 * Math.sin(pedal), 0.2, 1.0 - 0.8 * Math.sin(pedal + 1.6), 0.3, L.hFlail * lw);
    const twitch = 0.1 * Math.sin(t * 23) * bump(L.sinceSplat, 0.5, 0.55, 0.65, 0.75);
    mixLeg(lL, 0.05, 0.16, L.knees + twitch, 0.6, L.hSplat * lw);
    mixLeg(lR, 0.05, 0.16, L.knees - twitch, 0.6, L.hSplat * lw);
    // Up onto his knees (shoes still in the air), then one knee, the left foot planted.
    // These are set in the lawn's frame (whatever his tilt, `sp`), so knees and feet stay put
    // while he rights himself. A foot's pitch is about 0.92 × tilt + ankle; pointed toes (pitch
    // ≈ 3.5) keep the long shoes up off the grass.
    const sp = L.spin;
    mixLeg(lL, 0.74 - sp, 0.14, 1.35, 3.33 - 0.92 * sp, L.hPush * lw);
    mixLeg(lR, 0.74 - sp, 0.14, 1.35, 3.33 - 0.92 * sp, L.hPush * lw);
    mixLeg(lL, -1.0 - sp, 0.12, 2.4, 3.39 - 0.92 * sp, L.step * lw);
    mixLeg(lL, -1.81 - sp, 0.1, 1.81, -0.92 * sp, L.hKneel * lw);
    mixLeg(lR, -sp, 0.12, 1.95, 3.24 - 0.92 * sp, L.hKneel * lw);
    mixLeg(lL, -0.05, 0.12, 0.25 + 0.2 * Math.sin(t * 9), 0, L.woozy * lw);
    mixLeg(lR, 0.05, 0.12, 0.25 + 0.2 * Math.sin(t * 9 + 2.5), 0, L.woozy * lw);
    // Defeat: a bow (right foot back), knees buckle, then legs up in the air (or kicked up behind) and wobbling.
    mixLeg(lL, -0.25, 0.06, 0.15, 0, bow);
    mixLeg(lR, 0.35, 0.06, 0.12, 0.3, bow);
    mixLeg(lL, -0.05, 0.12, 0.45, 0, wobble);
    mixLeg(lR, 0.05, 0.12, 0.5, 0, wobble);
    const kick = after ? Math.sin(t * 8) : 0;
    mixLeg(lL, -1.45 + 0.12 * kick, 0.18, 0.12 + 0.35 * Math.max(0, kick), 0.3, legsUp);
    mixLeg(lR, -1.35 - 0.12 * kick, 0.22, 0.2 + 0.35 * Math.max(0, -kick), 0.3, legsUp);
    mixLeg(lL, 0.1, 0.16, 1.5 + 0.35 * kick, 0.6, bellyDown);
    mixLeg(lR, 0.1, 0.16, 1.5 - 0.35 * kick, 0.6, bellyDown);
    // Swallowed: kicking wildly.
    const thrash = t * 17;
    mixLeg(lL, -0.6 + 0.5 * Math.sin(thrash), 0.25, 0.9 + 0.6 * Math.sin(thrash + 1.3), 0.3, gulpW);
    mixLeg(lR, -0.6 - 0.5 * Math.sin(thrash), 0.25, 0.9 - 0.6 * Math.sin(thrash + 1.3), 0.3, gulpW);

    // --- Centre of gravity: the leap's height and flip, defeat, a squash on every crash -----------------
    const cogY = ko || gulp ? deathY : lerp(COG_Y, L.y, lw);
    const cogZ = ko || gulp ? deathZ : L.z * lw;
    const spinBase = ko || gulp ? deathSpin : L.spin * lw;
    this.cur.y = cogY;
    this.cur.z = cogZ;
    this.cur.spin = spinBase;
    let squash = 0;
    if (this.crashT >= 0 && this.crashT < 0.6) squash = Math.cos(this.crashT * 24) * Math.exp(-this.crashT * 8);
    else this.crashT = -1;
    const cartRoll = 0.42 * fLean * (1 - fShrug);
    b.cog!.position.set(0, cogY + bounce + 0.04 * windup * E, cogZ + 0.12 * lunge * E);
    b.cog!.rotation.set(
      spinBase - 0.35 * fl * (0.4 + air) * (1 - 0.6 * reel) - 0.2 * reel + 0.06 * Math.sin(t * 3.1) * daze,
      0,
      cartRoll + 0.07 * Math.sin(t * 4.3) * (daze + L.woozy * lw) + 0.05 * Math.sin(t * 5) * wobble,
    );
    b.cog!.scale.set(1 + 0.1 * squash, 1 + 0.06 * squash, 1 - 0.22 * squash);
    if (ko) this.body.position.y = -1.45 * sinkP;
    this.body.position.z = -0.1 * fl * (1 - air);

    // --- Hips -------------------------------------------------------------------------------------
    const idle = (1 - w) * (1 - E) * (1 - dying) * (1 - e) * (1 - leaping) * (1 - this.stagW);
    const roll = 0.07 * s * w + 0.015 * Math.sin(t * 1.3) * idle * m;
    const twist = -0.16 * c * w;
    const bob = (0.06 * Math.pow(1 - Math.abs(c), 2) - 0.025) * w + 0.008 * breathe * idle;
    b.hips!.position.set(0.02 * s * w, this.hipsY + bob - 0.04 * E - 0.05 * lunge * E - 0.05 * reel - 0.08 * daze - 0.05 * wobble, 0);
    b.hips!.rotation.set(0.06 * E + 0.1 * lunge * E - 0.1 * reel + 0.12 * fBow * fDip, twist, roll);
    const limb = this.limb;
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i]!;
      const sgn = i === 0 ? 1 : -1;
      limb.thigh[i]!.rotation.set(leg[0] - b.hips!.rotation.x, 0, sgn * leg[1] - roll * 0.9);
      limb.shin[i]!.rotation.x = leg[2];
      limb.foot[i]!.rotation.x = -(leg[0] + leg[2]) * 0.92 + leg[3];
    }

    // --- Spine and chest: chest out like a ringmaster -------------------------------------------------
    const slump = 0.09 * wear;
    const proud = (1 - dying) * (1 - leaping * Math.max(0, 1 - L.woozy - L.dust - L.twirl));
    b.spine!.rotation.set(
      -0.07 * proud + 0.1 * E + 0.4 * lunge * E - 0.2 * windup * E - 0.1 * fl + slump + 0.55 * fDip + 0.15 * fBow - 0.1 * reel + 0.1 * daze +
        lw * (-0.1 * L.hup + 0.4 * L.crouch - 0.05 * L.launch + 0.45 * L.tuck - 0.12 * L.split + 0.2 * L.uhoh - 0.1 * L.flail - 0.15 * L.splat - 0.25 * L.push + 0.3 * L.kneel + 0.12 * L.woozy + 0.15 * L.dust) +
        0.7 * bow + 0.15 * wobble - 0.2 * fall * (1 - after) + 0.25 * gulpW * Math.sin(t * 9),
      0.08 * fJuggle * Math.sin(t * 5.5) + savour,
      -0.6 * roll + 0.2 * fLean * (1 - fShrug),
    );
    b.chest!.rotation.set(
      -0.12 * proud * (1 - E * 0.5) + 0.05 * E - 0.15 * open * E + 0.3 * lunge * E - 0.15 * windup * E - 0.25 * fl + slump * 0.5 + 0.25 * fDip - 0.06 * reel +
        lw * (-0.18 * L.hup + 0.2 * L.crouch + 0.3 * L.tuck - 0.2 * L.split - 0.1 * L.flail - 0.15 * L.push + 0.1 * L.kneel) +
        0.25 * bow - 0.1 * fShrug,
      0.18 * c * w + 0.2 * fTwirl + 0.15 * flourish * E + savour * 0.5,
      -0.25 * roll + 0.05 * Math.sin(t * 13) * gulpW,
    );

    // --- Arms ---------------------------------------------------------------------------------------------
    const [aL, aR] = this.arms;
    // Base: hands on hips, a ringmaster at ease.
    for (let k = 0; k < 8; k++) aL[k] = aR[k] = AKIMBO[k]!;
    aL[5] += 0.05 * breathe;
    aR[5] += 0.05 * breathe;
    // The strut: arms swinging in big arcs, hands flicking with a flourish.
    for (let i = 0; i < 2; i++) {
      const gi = g + (i === 0 ? 0 : Math.PI);
      const cg = Math.cos(gi);
      mixArm(this.arms[i]!, 0, 0.62 * cg - 0.08, 0.2, -0.45 - 0.55 * Math.max(0, -cg), 0.3, 0.3 + 0.35 * Math.sin(gi + 0.9), 0.1, -0.15, w);
    }
    // Fidgets.
    mixArm(aR, -1.0, -0.55, 0.15, -1.55, 0.2, 0.3, 0, 0.35, fBow);
    mixArm(aL, 0, 0.5, 1.05, -0.15, 0.5, -0.6 + 0.3 * Math.sin(fT * 9), 0, -0.3, fBow);
    mixArmTo(aR, TWIRL, fTwirl);
    mixArmTo(aL, AKIMBO, fTwirl);
    mixArmTo(aL, TADA, fCart);
    mixArmTo(aR, TADA, fCart);
    mixArm(aL, 0, -0.35, 0.55, -1.3, 1.4, -0.5, 0, -0.3, fShrug);
    mixArm(aR, 0, -0.35, 0.55, -1.3, 1.4, -0.5, 0, -0.3, fShrug);
    const toss = Math.sin(fT * 11);
    mixArm(aL, -0.2, -0.5 - 0.25 * Math.max(0, toss), 0.25, -1.35 - 0.3 * Math.max(0, toss), 1.3, -0.3 - 0.4 * Math.max(0, toss), 0, -0.1, fJuggle);
    mixArm(aR, -0.2, -0.5 - 0.25 * Math.max(0, -toss), 0.25, -1.35 - 0.3 * Math.max(0, -toss), 1.3, -0.3 - 0.4 * Math.max(0, -toss), 0, -0.1, fJuggle);
    // Eating: left hand on hip, the right presenting the dish; "ta-da!", dive, chomp, twirl.
    mixArmTo(aL, AKIMBO, E);
    mixArmTo(aR, PRESENT, E);
    mixArmTo(aR, TADA, windup * E);
    mixArm(aR, 0, -1.45, 0.35, -0.3, 0.6, -0.2, 0, 0.2, lunge * E);
    mixArmTo(aR, TWIRL, flourish * E);
    // Climbing out: ta-da!
    mixArmTo(aL, TADA, e * (1 - ko));
    mixArmTo(aR, TADA, e * (1 - ko));
    // Shoved: arms pinwheeling forward; dazed, they dangle and sway.
    const pin = t * 16;
    mixArm(aL, 0, -1.2 + 1.1 * Math.sin(pin), 1.25, -0.3, 0, -0.3, 0, -0.3, reel);
    mixArm(aR, 0, -1.2 + 1.1 * Math.sin(pin + 2.2), 1.25, -0.3, 0, -0.3, 0, -0.3, reel);
    mixArm(aL, 0, 0.1 + 0.15 * Math.sin(t * 4), 0.25, -0.25, 0, 0.3, 0, 0.2, daze);
    mixArm(aR, 0, 0.1 - 0.15 * Math.sin(t * 4), 0.25, -0.25, 0, 0.3, 0, 0.2, daze);
    // The leap.
    mixArmTo(aL, TADA, L.hHup * lw);
    mixArmTo(aR, TADA, L.hHup * lw);
    mixArm(aL, 0, 1.05, 0.25, -0.25, 0, -0.4, 0, 0.1, L.hCrouch * lw);
    mixArm(aR, 0, 1.05, 0.25, -0.25, 0, -0.4, 0, 0.1, L.hCrouch * lw);
    mixArm(aL, 0, -2.95, 0.12, -0.05, 0, -0.2, 0, -0.1, L.hLaunch * lw);
    mixArm(aR, 0, -2.95, 0.12, -0.05, 0, -0.2, 0, -0.1, L.hLaunch * lw);
    mixArm(aL, -0.8, -1.25, 0.3, -1.0, 0.4, 0.2, 0, 0.8, L.hTuck * lw);
    mixArm(aR, -0.8, -1.25, 0.3, -1.0, 0.4, 0.2, 0, 0.8, L.hTuck * lw);
    mixArmTo(aL, TADA, L.hSplit * lw);
    mixArmTo(aR, TADA, L.hSplit * lw);
    mixArm(aL, 0, -0.6, 1.6, -1.4, 1.2, -0.6, 0, -0.4, L.hUhoh * lw);
    mixArm(aR, 0, -0.6, 1.6, -1.4, 1.2, -0.6, 0, -0.4, L.hUhoh * lw);
    const mill = t * 21;
    mixArm(aL, 0, -1.6 + 1.5 * Math.sin(mill), 0.7 + 0.4 * Math.cos(mill), -0.3, 0, -0.4, 0, -0.4, L.hFlail * lw);
    mixArm(aR, 0, -1.6 + 1.5 * Math.sin(mill + 2.5), 0.7 + 0.4 * Math.cos(mill + 2.5), -0.3, 0, -0.4, 0, -0.4, L.hFlail * lw);
    const fingers = 0.25 * Math.sin(t * 19) * bump(L.sinceSplat, 0.45, 0.5, 0.62, 0.7);
    mixArm(aL, 0, 0.15, 2.5, -0.15, 0, -0.3, 0, 0.1 + fingers, L.hSplat * lw);
    mixArm(aR, 0, 0.15, 2.5, -0.15, 0, -0.3, 0, 0.1 - fingers, L.hSplat * lw);
    // Push-up: hands planted by his shoulders, elbows bent, then pressing straight.
    const bent = 1 - L.rise;
    mixArm(aL, 0, -1.25 + 0.8 * bent, 0.3 + 0.4 * bent, -0.2 - 1.3 * bent, 0.8, -1.2 + 0.5 * bent, 0, -0.2, L.hPush * lw);
    mixArm(aR, 0, -1.25 + 0.8 * bent, 0.3 + 0.4 * bent, -0.2 - 1.3 * bent, 0.8, -1.2 + 0.5 * bent, 0, -0.2, L.hPush * lw);
    mixArm(aL, 0, -0.55, 0.15, -0.5, 0.6, 0.2, 0, 0.3, L.hKneel * lw);
    mixArm(aR, 0, -0.55, 0.15, -0.5, 0.6, 0.2, 0, 0.3, L.hKneel * lw);
    mixArm(aL, 0, 0.1 + 0.2 * Math.sin(t * 5), 0.2, -0.2, 0, 0.2, 0, 0.2, L.hWoozy * lw);
    mixArm(aR, 0, 0.1 - 0.2 * Math.sin(t * 5), 0.2, -0.2, 0, 0.2, 0, 0.2, L.hWoozy * lw);
    const pat = Math.sin(t * 28);
    mixArm(aL, PAT[0], PAT[1] + 0.1 * pat, PAT[2], PAT[3] - 0.2 * pat, PAT[4], PAT[5], PAT[6], PAT[7], L.hDust * lw);
    mixArm(aR, -0.3, -0.05 - 0.15 * pat, 0.22, -0.55 + 0.25 * pat, 0, 0.4, 0, -0.1, L.hDust * lw);
    mixArmTo(aL, AKIMBO, L.twirl * lw);
    mixArmTo(aR, TWIRL, L.twirl * lw);
    // Defeat: a sweeping bow, then arms flung out as he topples, splayed on the lawn.
    mixArm(aR, -1.0, -0.55, 0.15, -1.55, 0.2, 0.3, 0, 0.35, bow);
    mixArm(aL, 0, 0.5, 1.1, -0.15, 0.5, -0.6, 0, -0.3, bow);
    mixArm(aL, 0, -0.2, 1.4, -0.2, 0, -0.3, 0, -0.2, wobble + fall);
    mixArm(aR, 0, -0.2, 1.4, -0.2, 0, -0.3, 0, -0.2, wobble + fall);
    // Swallowed: arms waving frantically overhead.
    mixArm(aL, 0, -0.3 + 0.4 * Math.sin(thrash * 1.1), 2.4 + 0.35 * Math.sin(thrash * 1.3), -0.4 - 0.4 * Math.sin(thrash), 0, -0.5, 0, -0.4, gulpW);
    mixArm(aR, 0, -0.3 - 0.4 * Math.sin(thrash * 1.1), 2.4 - 0.35 * Math.sin(thrash * 1.3), -0.4 + 0.4 * Math.sin(thrash), 0, -0.5, 0, -0.4, gulpW);
    const twirlHand = (fTwirl + L.twirl * lw + flourish * E) * Math.sin(t * 16) * 0.6;
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i]!;
      const sgn = i === 0 ? 1 : -1;
      const flail = -0.5 * fl * (0.5 + air);
      limb.upperArm[i]!.rotation.set(a[1] + flail, sgn * a[0], sgn * (a[2] + 0.25 * fl * air));
      limb.forearm[i]!.rotation.set(a[3], sgn * a[4], 0);
      limb.hand[i]!.rotation.set(a[5], i === 1 ? twirlHand : 0, sgn * a[6]);
      limb.fingers[i]!.rotation.set(0.15 * a[7], 0, -sgn * 1.45 * a[7]);
    }

    // --- Head ------------------------------------------------------------------------------------------
    b.neck!.rotation.x =
      -0.08 * proud - 0.05 * E + 0.15 * lunge * E - 0.2 * windup * E - 0.2 * fl + 0.2 * fDip + 0.05 * wear - 0.02 * reel +
      lw * (-0.15 * L.hup - 0.25 * L.crouch + 0.35 * L.tuck - 0.12 * L.split + 0.45 * L.uhoh - 0.2 * L.flail - 0.45 * L.splat - 0.35 * L.push) +
      0.25 * bow - 0.15 * e;
    if (m > 0 && calm) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        // Eyes on the road, and every so often a wink-ready glance at the crowd.
        const toCrowd = Math.random() < 0.5;
        this.yawTarget = toCrowd ? 0.4 + Math.random() * 0.2 : (Math.random() * 2 - 1) * 0.15;
        this.lookTarget.set(toCrowd ? 0.22 : (Math.random() * 2 - 1) * 0.15, (Math.random() * 2 - 1) * 0.06);
        this.nextLook = 1.4 + Math.random() * 2.5;
      }
    } else if (!calm) {
      this.yawTarget = 0;
      this.lookTarget.set(0, E > 0.5 ? -0.2 : 0);
    }
    const juggleLook = fJuggle * Math.sin(fT * 5.5);
    const yaw = this.yawTarget * (1 - fTwirl) - 0.3 * fTwirl + 0.35 * juggleLook + 0.3 * fBow * (1 - fDip) - 0.2 * L.twirl * lw;
    this.yaw = damp(this.yaw, yaw, 5, dt);
    const shake = Math.sin(t * 30) * 0.35 * lw * bump(L.sinceSplat, 0.95, 1.05, 1.2, 1.3);
    b.head!.rotation.y = this.yaw + shake + savour + 0.2 * Math.sin(t * 2.7) * daze;
    const loll = (daze + L.stars * lw * 0.6 + wobble) * Math.sin(t * 3.4);
    this.springs.head.update(
      dt,
      -0.08 * proud + 0.05 * E - 0.15 * open * E + 0.1 * lunge * E - 0.15 * fl + 0.05 * wear - 0.22 * fJuggle * (0.6 + 0.4 * Math.abs(juggleLook)) + 0.12 * fShrug + 0.1 * loll * 0.5 - 0.25 * L.hup * lw + 0.2 * L.uhoh * lw - 0.15 * gulpW,
      0.05 * s * w - 0.18 * fTwirl + 0.18 * fShrug + 0.2 * loll - 0.18 * L.twirl * lw + 0.12 * fLean + 0.15 * Math.sin(t * 11) * gulpW,
    );

    // Eyes: blink; squeezed shut in the tuck, popping in the "uh-oh", crossed and spinning when dazed.
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && ko === 0) {
      this.blinkT = 0;
      this.nextBlink = 2 + Math.random() * 3.5;
    }
    let blink = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      blink = Math.sin(Math.min(1, this.blinkT / BLINK_TIME) * Math.PI);
      if (this.blinkT > BLINK_TIME) this.blinkT = -1;
    }
    const dizzy = Math.max(daze, L.stars * lw, after * (1 - sinkP), wobble);
    const wink = bump(fT, 0.55, 0.65, 0.95, 1.1) * fTwirl;
    const shut = Math.max(blink, Math.min(1, fl * 1.5) * 0.8, L.tuck * lw * 0.95, L.splat * lw * (1 - L.stars) * 0.9, fDip * 0.85, bow * 0.7);
    const wide = Math.max(L.uhoh * lw, L.flail * lw, gulpW, reel, L.hup * lw * 0.6);
    const lidOpen = -0.35 * wide + 0.1 * wear + 0.25 * dizzy;
    b.lidL!.rotation.x = lidOpen + (1.05 - lidOpen) * Math.max(shut, wink);
    b.lidR!.rotation.x = lidOpen + (1.05 - lidOpen) * shut;
    this.look.set(damp(this.look.x, this.lookTarget.x, 6, dt), damp(this.look.y, this.lookTarget.y, 6, dt));
    const spiral = t * 9;
    const cross = dizzy;
    const lookDown = 0.4 * L.uhoh * lw;
    b.pupilL!.rotation.set(
      -this.look.y * (1 - cross) + lookDown + 0.25 * Math.sin(spiral) * cross - 0.3 * fJuggle,
      this.look.x * (1 - cross) - 0.32 * cross + 0.25 * Math.cos(spiral) * cross + 0.3 * juggleLook,
      0,
    );
    b.pupilR!.rotation.set(
      -this.look.y * (1 - cross) + lookDown - 0.25 * Math.sin(spiral) * cross - 0.3 * fJuggle,
      this.look.x * (1 - cross) + 0.32 * cross - 0.25 * Math.cos(spiral) * cross + 0.3 * juggleLook,
      0,
    );

    // Brows: arched high with showmanship; up in alarm; knitted in a daze.
    const lift = 0.01 + 0.022 * wide + 0.014 * (L.hup * lw + L.split * lw + windup * E + fCart) + 0.012 * fTwirl - 0.008 * dizzy - 0.012 * fl;
    b.browL!.position.copy(this.restPos.browL);
    b.browL!.position.y += lift + 0.012 * fTwirl;
    b.browR!.position.copy(this.restPos.browR);
    b.browR!.position.y += lift - 0.006 * fTwirl;
    b.browL!.rotation.z = -0.25 * wide + 0.2 * dizzy - 0.15 * fTwirl;
    b.browR!.rotation.z = 0.25 * wide - 0.2 * dizzy;

    // Mouth: the grin is always there; the jaw drops to chomp, to gasp, to scream on the way down.
    b.jaw!.rotation.x =
      0.02 + 0.6 * open * E + chew * E + 0.04 * E + 0.25 * fl + 0.3 * L.uhoh * lw + 0.55 * L.flail * lw + 0.35 * L.splat * lw * (1 - L.stars) + 0.2 * L.stars * lw + 0.25 * reel + 0.12 * dizzy +
      0.4 * gulpW * (0.7 + 0.3 * Math.sin(t * 20)) + 0.25 * e * (1 - ko) + 0.15 * after * (1 - sinkP) + 0.12 * fShrug;

    // --- Moustache: bouncing, streaming in the air, drooping with wear, the left half coming unstuck -----------
    this.unstuck = damp(this.unstuck, this.lost.has("stacheL") ? 1 : 0, 3, dt);
    const droop = 0.35 * wear;
    const stream = 0.6 * (L.flail + L.uhoh * 0.5) * lw + 0.3 * air;
    this.springs.stacheL.update(dt, -0.05 * Math.sin(2 * g) * w + 0.12 * chew * E - stream * 0.3, -0.04 + 0.06 * Math.sin(2 * g + 1) * w - 0.1 * droop + 0.25 * stream - 1.3 * this.unstuck);
    this.springs.stacheR.update(dt, -0.05 * Math.sin(2 * g + 0.4) * w + 0.12 * chew * E - stream * 0.3, 0.04 - 0.06 * Math.sin(2 * g + 1.4) * w + 0.1 * droop - 0.25 * stream);
    this.springs.stacheTipL.update(dt, 0.1 * Math.sin(2 * g - 1) * w, -0.6 * droop + 0.3 * stream + 0.45 * this.unstuck);
    this.springs.stacheTipR.update(dt, 0.1 * Math.sin(2 * g - 1.3) * w, 0.6 * droop - 0.3 * stream - 0.3 * fTwirl - 0.3 * L.twirl * lw);
    this.springs.kissCurl.update(dt, 0.15 * Math.sin(2 * g - 1.2) * w - 0.3 * stream, 0.1 * s * w);
    this.springs.tassel.update(dt, 0.35 * Math.sin(2 * g - 1.6) * w - 0.8 * air + 0.4 * gulpW * Math.sin(t * 14), 0.3 * Math.sin(g - 0.6) * w + 0.3 * fLean);
    this.springs.sash.update(dt, 0.25 * Math.sin(2 * g - 1.0) * w - 0.6 * air - 0.2 * E, 0.2 * Math.sin(g) * w + 0.3 * roll + 0.2 * fLean);

    // --- Curly toes: boing on every step; the left uncurls once its pompom is gone ------------------------------
    this.uncurl = damp(this.uncurl, this.lost.has("pomL") ? 1 : 0, 1.2, dt);
    const toeStream = -0.3 * air;
    this.springs.toeL.update(dt, 0.08 * Math.sin(g + 0.5) * w + 0.25 * this.uncurl + toeStream, 0);
    this.springs.toeR.update(dt, 0.08 * Math.sin(g + 0.5 + Math.PI) * w + toeStream, 0);
    this.springs.curlL.update(dt, 0.12 * Math.sin(g - 0.8) * w + 1.15 * this.uncurl + 0.2 * toeStream, 0.06 * Math.sin(g) * w);
    this.springs.curlR.update(dt, 0.12 * Math.sin(g - 0.8 + Math.PI) * w + 0.2 * toeStream + 0.15 * wear, -0.06 * Math.sin(g) * w);

    // --- Keep his head, hands, knees and shoes out of the lawn as he sprawls and scrambles up ------------------------
    if ((leaping || ko || this.stagW > 0.01) && !gulp) b.cog!.position.y += this.sunk() * (1 - sinkP);

    // --- Grown-in extras: tears, stars, dust ------------------------------------------------------------------
    this.grow("tearChest", this.lost.has("tearChest") ? 1 : 0, 12, dt);
    this.grow("tearHip", this.lost.has("tearHip") ? 1 : 0, 12, dt);
    this.grow("tearKnee", this.lost.has("tearKnee") ? 1 : 0, 12, dt);
    const starsOn = Math.max(L.stars * lw, 0.75 * daze, after * (1 - sinkP) * (d < 0.95 ? 1 : 0));
    this.grow("halo", starsOn > 0.02 ? starsOn : 0, 9, dt);
    if (this.grown.halo > 1e-3) {
      // Ride above his head (wherever it is), level with the lawn, spinning.
      b.head!.updateWorldMatrix(true, false);
      _p.set(0, 0.24, 0.02).applyMatrix4(b.head!.matrixWorld);
      b.root!.worldToLocal(_p);
      b.halo!.position.set(_p.x, _p.y + 0.36, _p.z);
      b.halo!.rotation.y = t * 4.4;
      for (const star of this.starBones) star.rotation.set(0, -b.halo!.rotation.y, t * 3);
    }
    // Dust: a puff at each foot as he springs, a big cloud where he crashes down.
    for (let i = 0; i < DUST; i++) {
      const bone = this.dustBones[i]!;
      let size = 0;
      const ct = this.crashT;
      if (ct >= 0) {
        const p = Math.min(1, (ct - i * 0.025) / 0.55);
        if (p > 0) {
          const dir = DUST_DIRS[i]!;
          const flip = this.crashFaceDown ? 1 : -1;
          size = Math.sin(Math.PI * Math.pow(p, 0.55)) * dir[3];
          bone.position.set(dir[0] * (1 + 0.6 * p), 0.04 + 0.12 * p, flip * dir[2] * (1 + 0.4 * p) + this.crashZ);
        }
      } else if (i >= 3 && L.sinceTakeoff >= 0 && L.sinceTakeoff < 0.4 && lw > 0) {
        // Kicked up where he sprang from: it stays put while the game carries him off.
        const p = L.sinceTakeoff / 0.4;
        size = Math.sin(Math.PI * Math.pow(p, 0.6)) * 0.5;
        const sx = i === 3 ? 1 : -1;
        const travel = f.vaultDistance * clamp01((f.vault - VAULT_TIMING.takeoff) / VAULT_TIMING.air);
        bone.position.set(sx * (0.15 + 0.15 * p), 0.02 + 0.06 * p, 0.05 - travel);
      }
      bone.scale.setScalar(Math.max(1e-4, size));
    }

    // --- Colour: a pale flash on every hit, a dusty fade as he wears down --------------------------------------------
    const flash = f.hitFlash * f.hitFlash * 0.3;
    this.material.color.copy(WHITE).lerp(WORN_TINT, wear * 0.5);
    this.material.emissive.setRGB(flash + 0.04 * wear, flash + 0.04 * wear, flash * 0.9 + 0.035 * wear);
  }
}

/** Crash-landing dust: [x, unused, z, size] around the body (z along the body, flipped when on his back). */
const DUST_DIRS: readonly (readonly [number, number, number, number])[] = [
  [0.42, 0, 0.85, 1.0],
  [-0.4, 0, 0.7, 0.95],
  [0.5, 0, 0.0, 0.85],
  [-0.48, 0, -0.15, 0.9],
  [0.05, 0, -0.75, 0.8],
];

export const ACROBAT: EnemySpecies = {
  id: "acrobat",
  name: "The Acrobat",
  blurb: "A circus zombie with a grand moustache and enormous curly shoes. Leaps clean over the first plant in his way... then belly-flops.",
  speed: 0.6,
  speedJitter: 0.07,
  fieldScale: 1.12,
  createModel: () => new AcrobatModel(),
  combat: {
    maxHealth: 190,
    bite: { damage: 20, interval: 1 },
    // He plants his feet and lunges his head forward to bite, the mouth landing
    // about 0.92 units ahead of his position at nozzle height (1.6). Like the
    // Diva he stands a whisker short of that, so in front of a Seed Blaster the
    // chomp lands right on the nozzle's tip.
    reach: 1.0,
    body: { front: 0.5, back: 0.4, height: 2.7 },
  },
  vault: { clearance: 1.3 },
  // A Devouring Pitcher can swallow him whole.
  swallowable: true,
  hitVolumes: [new Box3(new Vector3(-0.45, 0, -0.45), new Vector3(0.45, 2.45, 0.75))],
  portrait: {
    camera: new Vector3(2.0, 2.1, 5.4),
    target: new Vector3(0, 1.22, 0.1),
    fov: 32,
  },
};
