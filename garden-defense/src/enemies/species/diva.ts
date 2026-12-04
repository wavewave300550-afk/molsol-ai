import {
  BufferAttribute,
  Box3,
  type Bone,
  type BufferGeometry,
  CatmullRomCurve3,
  Color,
  type ColorRepresentation,
  ConeGeometry,
  CubicBezierCurve3,
  type Curve,
  Euler,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Path,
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
import { Spring, easeInOutSine, easeOutCubic, window01 } from "../../utils/easing.ts";
import { damp } from "../../utils/math.ts";
import { fbm3, smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { type EnemyFrame, EnemyModelBase } from "../EnemyModelBase.ts";
import type { EnemySpecies } from "../types.ts";

/**
 * THE DIVA: a glamorous zombie who treats the lawn as her runway. A towering
 * blonde bouffant wig (glossy flip curls, a swoop over the brow and two
 * bouncing ringlets), a fluffy pink fur coat with a tufted shawl collar and
 * cuffs, pointy cat-eye sunglasses studded with rhinestones and worn low so
 * her heavy, eyeshadowed lids and long lashes peek over the top, bold berry
 * lips with a beauty mark, a pearl necklace, a tiny gold handbag on her arm
 * and berry stilettos with gold heels. Underneath it all: pale sage zombie
 * skin, a heart plaster on one knee, and a stocking wig cap with bobby pins
 * and a few scraggly real hairs.
 *
 * She catwalks (hips swaying, one foot crossing in front of the other, chin
 * up, wrists limp), flips her hair, pushes up her shades and blows kisses to
 * the audience. She eats with her pinky out (and a foot popped up behind).
 * Battle damage costs her the handbag, then fluff, a cracked and then a
 * missing lens, smudged makeup, and finally a heel.
 *
 * At half health the game enrages her: the wig flies off and lands on the
 * lawn, she screams, stomps, and then power-marches on, red in the face and
 * fuming. Defeat is a theatrical faint: the back of a hand to her brow, a
 * swoon, and a collapse onto her own coat, with stars circling.
 *
 * One skinned mesh (one draw call); springs drive the wig, ringlets, coat hem,
 * pearls and the handbag.
 */

const C = {
  skin: 0xa9c19d,
  skinLight: 0xc9dcbc,
  skinDark: 0x86a07f,
  blush: 0xf08aa6,
  lip: 0xb0164f,
  lipLight: 0xf0508a,
  lipDark: 0x74103a,
  mouth: 0x3c1229,
  tongue: 0xd56487,
  teeth: 0xfbf5e4,
  eye: 0xf6efc8,
  eyeShade: 0xd9d0a6,
  iris: 0x8a4fd0,
  pupil: 0x1c1028,
  liner: 0x221028,
  shadow: 0x9a52d6,
  shadowLight: 0xf0a3dc,
  lash: 0x170b1c,
  brow: 0x4a2a24,
  mole: 0x3a1d26,
  frame: 0xff3d9a,
  frameLight: 0xffa6d2,
  lens: 0x241433,
  lensLow: 0x5b3878,
  shine: 0xf2e6ff,
  gem: 0xffffff,
  gold: 0xf3c650,
  goldDark: 0xc4912a,
  wig: 0xf5cc5e,
  wigLight: 0xfff3b4,
  wigDark: 0xd59c34,
  wigDeep: 0xa86e1e,
  cap: 0xe4c19a,
  capDark: 0xbf9670,
  pin: 0x3b3742,
  hair: 0x4d3b2f,
  coat: 0xf79cc6,
  coatLight: 0xffd6ea,
  coatDark: 0xdb6aa0,
  coatDeep: 0xb8508a,
  belt: 0xc93b84,
  pearl: 0xfff8ee,
  pearlShade: 0xe2c9d9,
  shoe: 0xb0164f,
  shoeLight: 0xe4498a,
  sole: 0x4a0b22,
  bag: 0xf3c650,
  bagDark: 0xc79531,
  plaster: 0xff9cc8,
  flush: 0xff3b3b,
  smudge: 0x3b2a4e,
  steam: 0xf4f6fa,
  star: 0xffd84a,
} as const;

// Head ellipsoid; everything on the face hangs off it.
const HEAD_C = new Vector3(0, 2.15, 0.04);
const HEAD_R = new Vector3(0.28, 0.31, 0.28);
// The bouffant: a big dome set high and back on the head.
const WIG_C = new Vector3(0, 2.56, -0.12);
const WIG_R = new Vector3(0.46, 0.39, 0.43);
const WIG_PIVOT = new Vector3(0, 2.45, -0.06);
// Eyes and the low-slung sunglasses.
const EYE_R = 0.09;
/** Eyelids are built half-closed (a bored, heavy-lidded look); blinking rotates them down. */
const LID_TILT = -1.12;
const GLASSES_AT = new Vector3(0, 2.152, 0.388);
const LENS_X = 0.108;
const LENS_Y = -0.03;
// The fur coat: a lathe profile [radius, height], squashed front-to-back.
const COAT_PROFILE: readonly (readonly [number, number])[] = [
  [0.335, 0.6],
  [0.36, 0.66],
  [0.345, 0.78],
  [0.315, 0.94],
  [0.28, 1.08],
  [0.285, 1.2],
  [0.315, 1.32],
  [0.33, 1.42],
  [0.325, 1.5],
  [0.3, 1.57],
  [0.24, 1.625],
  [0.16, 1.66],
  [0.1, 1.68],
  [0.07, 1.69],
];
const COAT_Z = 0.82;

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const col = (c: ColorRepresentation) => new Color(c);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Rises from a to b, holds, falls from c to d. */
const bump = (x: number, a: number, b: number, c: number, d: number) => smoothstep(a, b, x) * (1 - smoothstep(c, d, x));

function coatRadius(y: number): number {
  const p = COAT_PROFILE;
  if (y <= p[0]![1]) return p[0]![0];
  for (let i = 1; i < p.length; i++) {
    const [r1, y1] = p[i]!;
    const [r0, y0] = p[i - 1]!;
    if (y <= y1) return lerp(r0, r1, (y - y0) / (y1 - y0));
  }
  return p[p.length - 1]![0];
}

/** A point on the coat's surface at height y, angle phi (0 = front), pushed out by `out`. */
function coatPoint(y: number, phi: number, out = 0): Vector3 {
  const r = coatRadius(y) + out;
  return v(Math.sin(phi) * r, y, Math.cos(phi) * r * COAT_Z);
}

function blobAt(center: Vector3, radii: Vector3, seed: number, bottom: ColorRepresentation, top: ColorRepresentation, detail = 2, roughness = 0.1, q = new Quaternion()): BufferGeometry {
  const g = paintGradient(blobGeometry({ detail, seed, roughness }), bottom, top, { speckle: 0.04, seed });
  return g.applyMatrix4(new Matrix4().compose(center, q, radii));
}

function sphere(center: Vector3, r: number, w = 12, h = 8): BufferGeometry {
  return new SphereGeometry(r, w, h).translate(center.x, center.y, center.z);
}

function ellipsoid(center: Vector3, radii: Vector3, q = new Quaternion(), w = 14, h = 10): BufferGeometry {
  return new SphereGeometry(1, w, h).applyMatrix4(new Matrix4().compose(center, q, radii));
}

/** Rewrites existing vertex colours (adding white ones first if there are none). */
function recolor(g: BufferGeometry, fn: (p: Vector3, c: Color) => void): BufferGeometry {
  if (!g.attributes.color) paintBy(g, (_p, out) => out.fill(1));
  const pos = g.attributes.position as BufferAttribute;
  const colors = g.attributes.color as BufferAttribute;
  const p = new Vector3();
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    c.setRGB(colors.getX(i), colors.getY(i), colors.getZ(i));
    fn(p, c);
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  return g;
}

/** A tube along a curve whose radius varies along its length (curls, brows, lashes). */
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

const qFrom = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z));
const qAlong = (dir: Vector3, from = v(0, 0, 1)) => new Quaternion().setFromUnitVectors(from, dir.clone().normalize());

/** Pink fur: lumpy light and dark streaks. */
function furPaint(g: BufferGeometry, seed: number, base: ColorRepresentation = C.coat): BufferGeometry {
  const k = new Color();
  const b = col(base);
  const dark = col(C.coatDark);
  const light = col(C.coatLight);
  return paintBy(g, (p, out) => {
    const n = valueNoise3(p.x * 30 + seed, p.y * 30, p.z * 30, seed);
    const n2 = fbm3(p.x * 8, p.y * 8 + seed, p.z * 8, seed + 3);
    k.copy(b).lerp(dark, smoothstep(0.42, 0.05, n) * 0.55).lerp(light, smoothstep(0.5, 0.85, n2) * 0.6);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
}

/** One fluffy tuft of fur (a rough little blob, pale at the tip). */
function tuft(center: Vector3, radius: number, seed: number, up: Vector3 = v(0, 1, 0)): BufferGeometry {
  const g = blobGeometry({ detail: 1, seed: 100 + seed, roughness: 0.32, frequency: 2.6 }).clone();
  g.applyMatrix4(new Matrix4().compose(new Vector3(), qAlong(up, v(0, 1, 0)), v(radius, radius * 1.05, radius * 0.85)));
  const light = col(C.coatLight);
  const base = col(C.coat);
  const w = col(0xfff2f8);
  const k = new Color();
  const u = up.clone().normalize();
  const p0 = new Vector3();
  paintBy(g, (p, out) => {
    const t = p0.copy(p).normalize().dot(u);
    k.copy(base).lerp(light, smoothstep(-0.6, 0.6, t)).lerp(w, smoothstep(0.55, 1, t) * 0.6);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  return g.translate(center.x, center.y, center.z);
}

/** Glossy blonde: deep at the roots, combed strands, a soft sheen and a crisp wavy highlight band. */
const LIGHT_DIR = new Vector3(0.3, 0.8, 0.52).normalize();
function wigPaint(g: BufferGeometry, center: Vector3, seed: number, strands = 9): BufferGeometry {
  const k = new Color();
  const deep = col(C.wigDeep);
  const base = col(C.wig);
  const dark = col(C.wigDark);
  const light = col(C.wigLight);
  const n = new Vector3();
  return paintBy(g, (p, out) => {
    n.copy(p).sub(center).normalize();
    const a = Math.atan2(n.x, n.z);
    const strand = Math.sin(a * strands + n.y * 5 + seed) * 0.5 + 0.5;
    const sheen = Math.pow(Math.max(0, n.dot(LIGHT_DIR)), 4);
    const band = bump(n.y + 0.08 * Math.sin(a * 7 + seed), 0.42, 0.5, 0.64, 0.72) * smoothstep(-0.4, 0.5, n.x * 0.45 + n.z * 0.9);
    k.copy(deep).lerp(base, smoothstep(-0.75, 0.1, n.y)).lerp(dark, strand * 0.32).lerp(light, Math.max(sheen * 0.45, band * 0.9));
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
}

/** Hair strands along a tube (from `taperTube`): alternating light and dark locks with a glossy top. */
function strandPaint(g: BufferGeometry, segments: number, radial: number, seed: number): BufferGeometry {
  const nrm = g.attributes.normal as BufferAttribute;
  const colors = new Float32Array(nrm.count * 3);
  const k = new Color();
  const n = new Vector3();
  const deep = col(C.wigDeep);
  const base = col(C.wig);
  const dark = col(C.wigDark);
  const light = col(C.wigLight);
  for (let i = 0; i <= segments; i++) {
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      n.fromBufferAttribute(nrm, idx);
      const strand = (j + seed) % 3 === 0 ? 1 : 0;
      const gloss = smoothstep(0.6, 0.85, n.dot(LIGHT_DIR));
      k.copy(base).lerp(deep, smoothstep(0.1, -0.9, n.y) * 0.7).lerp(dark, strand * 0.4).lerp(light, gloss * 0.85);
      colors[idx * 3] = k.r;
      colors[idx * 3 + 1] = k.g;
      colors[idx * 3 + 2] = k.b;
    }
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  return g;
}

/** A fat glossy curl: a torus rolled around `axis`. */
function curl(center: Vector3, axis: Vector3, R: number, r: number, seed: number, tubular = 11): BufferGeometry {
  const g = new TorusGeometry(R, r, 7, tubular);
  g.applyMatrix4(new Matrix4().compose(center, qAlong(axis), v(1, 1, 1)));
  return wigPaint(g, center, seed, 3);
}

/** Cat-eye lens outline (left lens: the upswept point is at +x). */
const EYE_SAMPLES = 32;
/** Index of the outline sample at the cat-eye point. */
const EYE_TIP = 3;
function catEye(grow: number, side: number, samples = EYE_SAMPLES): Vector2[] {
  const pts: Vector2[] = [];
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    let x = Math.cos(a) * (0.094 + grow);
    let y = Math.sin(a) * (0.058 + grow);
    if (y > 0) y *= 0.82;
    const tip = Math.pow(Math.max(0, Math.cos(a - (EYE_TIP / EYE_SAMPLES) * Math.PI * 2)), 16);
    x += tip * (0.05 + grow * 1.6);
    y += tip * (0.06 + grow * 1.3);
    pts.push(new Vector2(x * side, y));
  }
  return pts;
}

/** Wraps flat glasses parts round the face, then moves them onto the nose. */
const GLASSES_M = new Matrix4().compose(GLASSES_AT, qFrom(-0.06, 0, 0), v(1, 1, 1));
function wrapGlasses(g: BufferGeometry): BufferGeometry {
  const pos = g.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, pos.getZ(i) - 1.9 * x * x);
  }
  g.computeVertexNormals();
  return g.applyMatrix4(GLASSES_M);
}

function starGeometry(size: number): BufferGeometry {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = (i % 2 === 0 ? 1 : 0.46) * size;
    if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  shape.closePath();
  const g = new ExtrudeGeometry(shape, { depth: size * 0.3, bevelEnabled: true, bevelThickness: size * 0.12, bevelSize: size * 0.12, bevelSegments: 1 });
  return g.translate(0, 0, -size * 0.15);
}

/** Things that can come off in battle, keyed by the bone that carries them. */
type LooseKey = "wig" | "bag" | "lensL" | "heelR";
const LOOSE_KEYS: readonly LooseKey[] = ["wig", "bag", "lensL", "heelR"];

interface DivaAssets {
  rig: RigTemplate;
  /** Stand-alone copies of each loose part, centred on its bone's pivot. */
  loose: Record<LooseKey, BufferGeometry>;
  /** A clump of pink fluff, knocked off the coat. */
  fluff: BufferGeometry;
}

function buildRig(): DivaAssets {
  const r = new RigBuilder();
  const loose = new Map<LooseKey, PartBuilder>();
  /** Adds a part to the rig, and a copy to the stand-alone piece that can come off. */
  const shed = (geometry: BufferGeometry, bone: string, piece: LooseKey, options: PartOptions = {}) => {
    let builder = loose.get(piece);
    if (!builder) loose.set(piece, (builder = new PartBuilder()));
    builder.add(geometry.clone(), options);
    r.add(geometry, bone, options);
  };

  // --- Landmarks ---------------------------------------------------------------------
  const eyeSurf = [1, -1].map((s) => onEllipsoid(HEAD_C, HEAD_R, v(s * 0.4, 0.13, 0.9)));
  const eyes = eyeSurf.map((e) => e.point.clone().addScaledVector(e.normal, -0.036));
  const eyeN = eyeSurf.map((e) => e.normal.clone());
  const lensC = [1, -1].map((s) => v(s * LENS_X, LENS_Y, 0.004 - 1.9 * LENS_X * LENS_X).applyMatrix4(GLASSES_M));
  const browC = [1, -1].map((s) => onEllipsoid(HEAD_C, HEAD_R, v(s * 0.42, 0.4, 0.82)).point);
  const crown = onEllipsoid(HEAD_C, HEAD_R, v(0, 1, 0.05)).point;
  const L_SHOULDER = v(0.29, 1.58, 0);
  const L_ELBOW = v(0.36, 1.22, -0.01);
  const L_WRIST = v(0.4, 0.89, 0.02);
  const mirror = (p: Vector3, s: number) => v(p.x * s, p.y, p.z);

  // --- Skeleton --------------------------------------------------------------------------
  r.bone("root", [0, 0, 0])
    .bone("hips", [0, 1.02, 0], "root")
    .bone("spine", [0, 1.22, 0], "hips")
    .bone("chest", [0, 1.42, 0], "spine")
    .bone("neck", [0, 1.64, 0.01], "chest")
    .bone("head", [0, 1.9, 0.04], "neck")
    .bone("jaw", [0, 2.02, 0.05], "head")
    .bone("lidL", eyes[0]!, "head")
    .bone("lidR", eyes[1]!, "head")
    .bone("pupils", eyes[0]!.clone().add(eyes[1]!).multiplyScalar(0.5), "head")
    .bone("browL", browC[0]!, "head")
    .bone("browR", browC[1]!, "head")
    .bone("glasses", GLASSES_AT, "head")
    .bone("lensL", lensC[0]!, "glasses")
    .bone("crack", lensC[1]!, "glasses")
    .bone("wig", WIG_PIVOT, "head")
    .bone("curlL", [0.3, 2.22, 0.1], "wig")
    .bone("curlR", [-0.3, 2.22, 0.1], "wig")
    .bone("hairs", crown, "head")
    .bone("smudge", [0, 2.02, 0.3], "head")
    .bone("flush", [0, 2.08, 0.3], "head")
    .bone("steamL", [0.27, 2.11, 0.02], "head")
    .bone("steamR", [-0.27, 2.11, 0.02], "head")
    .bone("halo", [0, 2.5, -0.02], "head")
    .bone("star0", [0.62, 2.5, -0.02], "halo")
    .bone("star1", [-0.31, 2.5, 0.52], "halo")
    .bone("star2", [-0.31, 2.5, -0.56], "halo")
    .bone("pearls", [0, 1.66, 0.04], "chest")
    .bone("collarFluff", [0, 1.6, 0], "chest")
    .bone("coatHem", [0, 1.02, 0], "hips")
    .bone("hemFluff", [0, 0.66, 0], "coatHem");
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    r.bone(`upperArm${L}`, mirror(L_SHOULDER, s), "chest")
      .bone(`forearm${L}`, mirror(L_ELBOW, s), `upperArm${L}`)
      .bone(`hand${L}`, mirror(L_WRIST, s), `forearm${L}`)
      .bone(`fingers${L}`, mirror(L_WRIST, s).add(v(0, -0.09, 0)), `hand${L}`)
      .bone(`thigh${L}`, [s * 0.1, 1.0, 0], "hips")
      .bone(`shin${L}`, [s * 0.1, 0.58, 0.02], `thigh${L}`)
      .bone(`foot${L}`, [s * 0.1, 0.2, -0.02], `shin${L}`);
  }
  r.bone("bag", L_ELBOW.clone().lerp(L_WRIST, 0.38), "forearmL");
  r.bone("heelR", [-0.1, 0.13, -0.075], "footR");

  // --- Head --------------------------------------------------------------------------------
  const blush = col(C.blush);
  const cheeks = [v(0.17, 2.04, 0.25), v(-0.17, 2.04, 0.25)];
  // Skin shaded by height (so the jaw and cranium meet without a seam), with rouged cheeks.
  const skinFace = (g: BufferGeometry) =>
    paintBy(g, (p, out) => {
      const k = col(C.skinDark).lerp(col(C.skin), smoothstep(1.8, 2.02, p.y)).lerp(col(C.skinLight), smoothstep(2.05, 2.42, p.y) * 0.8);
      for (const ch of cheeks) k.lerp(blush, (1 - smoothstep(0.02, 0.085, p.distanceTo(ch))) * 0.6);
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
  r.add(skinFace(blobAt(HEAD_C, HEAD_R, 31, C.skinDark, C.skinLight, 5, 0.025)), "head");

  // Jaw: the lower face down to a neat little chin, the full lower lip and the tongue.
  r.add(skinFace(blobAt(v(0, 1.92, 0.09), v(0.18, 0.118, 0.2), 34, C.skinDark, C.skin, 3, 0.03, qFrom(0.12, 0, 0))), "jaw");
  r.add(ellipsoid(v(0, 1.905, 0.2), v(0.06, 0.022, 0.06), new Quaternion(), 10, 6), "jaw", { color: C.tongue });
  const lipPaint = (g: BufferGeometry, glossAt: Vector3) =>
    paintBy(g, (p, out) => {
      const k = col(C.lip).lerp(col(C.lipDark), smoothstep(0.0, -0.03, p.y - glossAt.y) * 0.5).lerp(col(C.lipLight), (1 - smoothstep(0.0, 0.028, p.distanceTo(glossAt))) * 0.85);
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
  const MOUTH_Y = 1.955;
  const lowerLipC = v(0, MOUTH_Y - 0.018, 0.293);
  r.add(lipPaint(ellipsoid(lowerLipC, v(0.07, 0.027, 0.034), qFrom(0.25, 0, 0), 12, 7), lowerLipC.clone().add(v(0.018, 0.016, 0.028))), "jaw");

  // Mouth: dark inside, pearly teeth (one smudged with lipstick), and the cupid's-bow upper lip.
  r.add(ellipsoid(v(0, MOUTH_Y - 0.03, 0.185), v(0.09, 0.07, 0.085), new Quaternion(), 10, 8), "head", { color: C.mouth });
  const teethC = v(0, MOUTH_Y - 0.004, 0.258);
  r.add(paintBy(new RoundedBoxGeometry(0.11, 0.03, 0.028, 2, 0.01).translate(teethC.x, teethC.y, teethC.z), (p, out) => {
    const k = Math.abs(p.x - 0.022) < 0.011 && p.y < teethC.y + 0.003 ? col(C.lipLight) : col(C.teeth);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  }), "head");
  for (const s of [1, -1]) {
    const lobe = v(s * 0.034, MOUTH_Y + 0.013, 0.282);
    r.add(lipPaint(ellipsoid(lobe, v(0.047, 0.02, 0.03), qFrom(0.35, 0, s * -0.24), 12, 7), lobe.clone().add(v(s * -0.008, 0.012, 0.024))), "head");
  }
  // Beauty mark, on the cheek that faces the audience.
  const moleAt = onEllipsoid(HEAD_C, HEAD_R, v(0.4, -0.48, 0.8));
  r.add(sphere(moleAt.point.clone().addScaledVector(moleAt.normal, 0.004), 0.014, 8, 6), "head", { color: C.mole });

  // A small upturned nose, peeking out under the shades.
  const nose = onEllipsoid(HEAD_C, HEAD_R, v(0, -0.32, 1));
  const noseC = nose.point.clone().addScaledVector(nose.normal, 0.012);
  r.add(blobAt(noseC.clone().add(v(0, 0.04, -0.012)), v(0.028, 0.055, 0.032), 36, C.skin, C.skinLight, 2, 0.02), "head");
  r.add(blobAt(noseC.clone().add(v(0, -0.004, 0.02)), v(0.04, 0.033, 0.034), 37, C.skin, C.skinLight, 2, 0.03, qFrom(-0.4, 0, 0)), "head");
  for (const s of [1, -1]) r.add(sphere(noseC.clone().add(v(s * 0.016, -0.028, 0.026)), 0.008, 6, 4), "head", { color: C.mouth });

  // Eyes: pale yellow zombie eyes with violet irises, peering over the shades.
  for (let i = 0; i < 2; i++) {
    const c = eyes[i]!;
    r.add(paintBy(sphere(c, EYE_R, 14, 10), (p, out) => {
      const k = col(C.eyeShade).lerp(col(C.eye), smoothstep(-EYE_R, EYE_R * 0.4, p.y - c.y));
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    }), "head");
    const look = eyeN[i]!.clone().add(v(-0.04 * (i === 0 ? 1 : -1), 0.42, 0)).normalize();
    const q = qAlong(look);
    const at = c.clone().addScaledVector(look, EYE_R * 0.94);
    r.add(new SphereGeometry(1, 10, 6).applyMatrix4(new Matrix4().compose(at, q, v(0.045, 0.045, 0.016))), "pupils", { color: C.iris });
    r.add(new SphereGeometry(1, 8, 5).applyMatrix4(new Matrix4().compose(at.clone().addScaledVector(look, 0.005), q, v(0.024, 0.026, 0.012))), "pupils", { color: C.pupil });
    r.add(sphere(at.clone().addScaledVector(look, 0.014).add(v(0.012, 0.014, 0)), 0.009, 6, 4), "pupils", { color: 0xffffff });
  }

  // Lids: eyeshadowed caps (built half-closed) with a dark liner rim and long curled lashes.
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const c = eyes[i]!;
    const n = eyeN[i]!;
    const lidR = EYE_R * 1.1;
    const cap = new SphereGeometry(lidR, 18, 8, 0, Math.PI * 2, 0, 1.78);
    paintBy(cap, (p, out) => {
      const theta = Math.acos(Math.min(1, Math.max(-1, p.y / lidR)));
      const k = col(C.shadowLight).lerp(col(C.shadow), smoothstep(0.5, 1.25, theta)).lerp(col(C.liner), smoothstep(1.5, 1.7, theta));
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
    const lid = new PartBuilder();
    lid.add(cap);
    // Lashes fan out from the rim, longest at the outer corner.
    for (let j = 0; j < 5; j++) {
      const phi = s * (-0.9 + j * 0.5);
      const outer = s * phi > 0 ? (s * phi) / 1.15 : 0;
      const th = 1.7;
      const radial = v(Math.sin(th) * Math.sin(phi), Math.cos(th), Math.sin(th) * Math.cos(phi));
      const root = radial.clone().multiplyScalar(lidR * 0.98);
      const len = 0.05 + 0.045 * outer;
      const side = v(Math.sin(phi), 0, Math.cos(phi)).multiplyScalar(0.25 * outer);
      const curve = new CubicBezierCurve3(
        root,
        root.clone().addScaledVector(radial, len * 0.45),
        root.clone().addScaledVector(radial, len * 0.8).add(v(0, len * 0.35, 0)).addScaledVector(side, len),
        root.clone().addScaledVector(radial, len * 0.75).add(v(0, len * 0.95, 0)).addScaledVector(side, len * 1.6),
      );
      lid.add(taperTube(curve, 5, 3, (t) => 0.0062 * (1 - t * 0.75)), { color: C.lash });
    }
    const lidGeo = lid.build();
    lidGeo.applyMatrix4(new Matrix4().makeRotationX(LID_TILT));
    lidGeo.applyMatrix4(new Matrix4().makeRotationY(Math.atan2(n.x, n.z) * 0.8));
    lidGeo.translate(c.x, c.y, c.z);
    r.add(lidGeo, s > 0 ? "lidL" : "lidR");
  }

  // Brows: thin, high, drawn-on arches.
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const pts = [
      [0.13, 0.3],
      [0.3, 0.43],
      [0.5, 0.45],
      [0.68, 0.33],
    ].map(([x, y]) => {
      const e = onEllipsoid(HEAD_C, HEAD_R, v(s * x!, y!, 0.86));
      return e.point.addScaledVector(e.normal, 0.012);
    });
    r.add(taperTube(new CatmullRomCurve3(pts), 14, 5, (t) => 0.016 * (1 - 0.55 * t) * (0.6 + 0.4 * Math.sin(Math.min(1, t * 4) * Math.PI * 0.5))), s > 0 ? "browL" : "browR", { color: C.brow });
  }

  // Ears with pearl drop earrings (mostly hidden under the curls).
  for (const s of [1, -1]) {
    const earC = v(s * 0.27, 2.13, 0.02);
    r.add(blobAt(earC, v(0.032, 0.055, 0.03), 38 + s, C.skinDark, C.skin, 1, 0.05, qFrom(0, s * 0.4, s * -0.1)), "head");
    r.add(sphere(v(s * 0.29, 2.07, 0.035), 0.013, 6, 4), "head", { color: C.gold });
    r.add(taperedCapsule(v(s * 0.29, 2.07, 0.035), v(s * 0.29, 2.02, 0.035), 0.004, 0.004, 4, 1), "head", { color: C.gold });
    r.add(paintBy(new SphereGeometry(0.024, 8, 6).scale(1, 1.25, 1).translate(s * 0.29, 2.0, 0.035), (p, out) => {
      const k = col(C.pearlShade).lerp(col(C.pearl), smoothstep(1.98, 2.02, p.y));
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    }), "head");
  }

  // Wig cap: a stocking cap with an elastic rim, bobby pins and a few scraggly real hairs.
  const capR = HEAD_R.clone().multiplyScalar(1.035);
  const cap = new SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, 1.36);
  cap.rotateX(-0.3);
  paintBy(cap, (p, out) => {
    const theta = Math.acos(Math.min(1, Math.max(-1, p.clone().applyAxisAngle(v(1, 0, 0), 0.3).y)));
    const mesh = valueNoise3(p.x * 18, p.y * 18, p.z * 18, 3);
    const k = col(C.cap).lerp(col(C.capDark), smoothstep(1.2, 1.32, theta) * 0.8 + mesh * 0.15);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  cap.applyMatrix4(new Matrix4().compose(HEAD_C, new Quaternion(), capR));
  r.add(cap, "head");
  for (const [dir, turn] of [
    [v(0.45, 0.75, 0.3), 0.6],
    [v(-0.5, 0.7, 0.25), -0.4],
    [v(0.15, 0.85, -0.45), 1.4],
    [v(-0.35, 0.6, -0.65), 0.2],
  ] as const) {
    const at = onEllipsoid(HEAD_C, capR, dir);
    const pin = new PartBuilder();
    pin.add(taperedCapsule(v(-0.045, 0, 0), v(0.045, 0, 0.006), 0.0055, 0.0055, 4, 1));
    pin.add(taperedCapsule(v(-0.045, 0, 0.004), v(0.04, 0, 0.018), 0.0055, 0.0045, 4, 1));
    const pg = pin.build().rotateY(turn);
    r.add(placeAlong(pg, at.point.clone().addScaledVector(at.normal, 0.004), at.normal), "head", { color: C.pin });
  }
  for (const [dx, dz, lean, wave, len] of [
    [-0.03, 0.02, -0.12, 0.05, 0.19],
    [0.0, -0.02, 0.02, -0.06, 0.21],
    [0.035, 0.03, 0.13, 0.04, 0.17],
    [0.06, -0.04, 0.2, -0.05, 0.14],
    [-0.06, -0.05, -0.2, 0.06, 0.13],
  ] as const) {
    const base = crown.clone().add(v(dx, -0.01, dz));
    const curve = new CubicBezierCurve3(base, base.clone().add(v(lean * 0.3 + wave, len * 0.35, 0)), base.clone().add(v(lean * 0.7 - wave, len * 0.7, wave)), base.clone().add(v(lean, len, -wave)));
    r.add(taperTube(curve, 6, 3, (t) => 0.008 * (1 - 0.5 * t)), "hairs", { color: C.hair });
  }

  // --- The bouffant wig: a core piled high with big, smooth, glossy puffs ------------------------
  const puff = (center: Vector3, radii: Vector3, seed: number, detail: number) =>
    wigPaint(blobGeometry({ detail, seed, roughness: 0.03, frequency: 1.2 }).clone().applyMatrix4(new Matrix4().compose(center, new Quaternion(), radii)), center, seed);
  shed(puff(WIG_C, WIG_R.clone().multiplyScalar(0.92), 41, 5), "wig", "wig");
  for (const [at, radii, seed] of [
    [v(0, 2.79, -0.07), v(0.31, 0.22, 0.3), 42],
    [v(0, 2.53, -0.37), v(0.33, 0.3, 0.22), 43],
    [v(0.29, 2.56, -0.11), v(0.2, 0.26, 0.3), 44],
    [v(-0.29, 2.56, -0.11), v(0.2, 0.26, 0.3), 45],
    [v(0, 2.63, 0.13), v(0.3, 0.2, 0.2), 46],
  ] as const) {
    shed(puff(at, radii, seed, 3), "wig", "wig");
  }
  // A ring of fat flip curls round the bottom, hiding the cap and her ears.
  const RING = 9;
  for (let i = 0; i < RING; i++) {
    const phi = 0.98 + (i / (RING - 1)) * (Math.PI * 2 - 1.96);
    const at = v(Math.sin(phi) * 0.38, 2.2 + 0.025 * Math.cos(i * 2.3), -0.11 + Math.cos(phi) * 0.4);
    const tangent = v(Math.cos(phi) * 0.38, 0, -Math.sin(phi) * 0.4);
    shed(curl(at, tangent, 0.05, 0.072, i), "wig", "wig");
  }
  // The swoop: a glossy sweep across her brow that ends in a curl.
  const swoop = new CatmullRomCurve3([
    v(0.37, 2.22, 0.06),
    v(0.25, 2.31, 0.25),
    v(0.05, 2.4, 0.31),
    v(-0.15, 2.5, 0.28),
    v(-0.29, 2.6, 0.17),
    v(-0.33, 2.68, 0.03),
    v(-0.25, 2.72, -0.05),
  ]);
  shed(strandPaint(taperTube(swoop, 36, 9, (t) => 0.03 + 0.07 * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (1 - 0.4 * t)), 36, 9, 1), "wig", "wig");
  // Bouncing ringlets in front of the ears.
  for (const s of [1, -1]) {
    const top = v(s * 0.3, 2.24, 0.1);
    const pts: Vector3[] = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      const a = t * Math.PI * 5;
      pts.push(top.clone().add(v(Math.cos(a) * 0.035 * s + s * 0.01, -0.24 * t, Math.sin(a) * 0.035)));
    }
    shed(strandPaint(taperTube(new CatmullRomCurve3(pts), 48, 5, (t) => 0.025 * (1 - 0.35 * t)), 48, 5, 2), s > 0 ? "curlL" : "curlR", "wig");
  }

  // --- Neck, pearls --------------------------------------------------------------------------
  r.add(taperedCapsule(v(0, 1.5, 0), v(0, 1.95, 0.05), 0.092, 0.085), "neck", { color: C.skinDark });
  const pearlCount = 15;
  for (let i = 0; i < pearlCount; i++) {
    const a = -1.65 + (i / (pearlCount - 1)) * 3.3;
    const front = Math.pow(Math.cos(a), 2);
    const y = 1.665 - 0.15 * front;
    const x = Math.sin(a) * (0.1 + 0.025 * front);
    const rr = coatRadius(y) + 0.015;
    const z = Math.max(0.065, COAT_Z * Math.sqrt(Math.max(0, rr * rr - x * x))) * front + 0.06 * (1 - front);
    const pr = 0.021 + 0.004 * front;
    const pc = v(x, y, z + pr * 0.5);
    r.add(paintBy(sphere(pc, pr, 6, 4), (p, out) => {
      const k = col(C.pearlShade).lerp(col(C.pearl), smoothstep(-pr, pr * 0.6, p.y - pc.y + (p.z - pc.z) * 0.5));
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    }), "pearls");
  }

  // --- The fur coat ------------------------------------------------------------------------
  const coatPts = new CatmullRomCurve3(COAT_PROFILE.map(([rr, y]) => v(rr, y, 0))).getPoints(18).map((p) => new Vector2(p.x, p.y));
  const lathe = new LatheGeometry(coatPts, 32);
  lathe.deleteAttribute("uv");
  lathe.deleteAttribute("normal");
  const coat = mergeVertices(lathe, 1e-4);
  {
    const pos = coat.attributes.position as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const a = Math.atan2(x, z);
      const fur = 1 + (valueNoise3(x * 13, y * 13, z * 13, 7) - 0.5) * 0.1 + (valueNoise3(x * 34, y * 34, z * 34, 8) - 0.5) * 0.05;
      let ny = y;
      // A ragged, tattered hem (hidden by fluff until it is knocked off).
      if (y < 0.62) ny = 0.6 + Math.abs(Math.sin(a * 6.5)) * 0.05 - 0.035 + Math.sin(a * 17) * 0.012;
      pos.setXYZ(i, x * fur, ny, z * fur * COAT_Z);
    }
    coat.computeVertexNormals();
  }
  furPaint(coat, 3);
  // V neckline showing the pearls on her collarbones.
  recolor(coat, (p, c) => {
    const vneck = p.z > 0 && p.y > 1.36 + 1.9 * Math.abs(p.x) ? 1 : 0;
    if (vneck) c.set(C.skin).lerp(col(C.skinLight), smoothstep(1.4, 1.6, p.y) * 0.4);
    c.multiplyScalar(lerp(0.82, 1, smoothstep(0.6, 1.0, p.y)));
  });
  const coatWeights = (p: Vector3): [string, string, number] => {
    if (p.y < 1.02) return ["coatHem", "hips", smoothstep(0.74, 1.02, p.y)];
    if (p.y < 1.3) return ["hips", "spine", smoothstep(1.05, 1.3, p.y)];
    return ["spine", "chest", smoothstep(1.3, 1.48, p.y)];
  };
  r.blend(coat, coatWeights);

  // Sash belt with a gold buckle.
  const beltY = 1.1;
  const belt = new TorusGeometry(coatRadius(beltY) + 0.012, 0.026, 5, 32).rotateX(Math.PI / 2).scale(1.02, 1, COAT_Z * 1.04).translate(0, beltY, 0);
  r.blend(belt, coatWeights, { color: C.belt });
  const buckleAt = coatPoint(beltY, 0, 0.03);
  r.blend(new RoundedBoxGeometry(0.085, 0.07, 0.02, 2, 0.008).translate(buckleAt.x, buckleAt.y, buckleAt.z), coatWeights, { color: C.gold });

  // Shawl collar: fluffy tufts lining the V and wrapping round the back of the neck.
  const collarPath = (u: number): { at: Vector3; up: Vector3; size: number } => {
    // u: 0 = bottom of the V on her left, 0.5 = back of the neck, 1 = bottom of the V on her right.
    const s = u < 0.5 ? 1 : -1;
    const k = u < 0.5 ? u * 2 : (1 - u) * 2; // 0 at the V's point, 1 behind the neck
    if (k < 0.45) {
      const t = k / 0.45;
      const y = 1.37 + t * 0.27;
      const x = s * ((y - 1.36) / 1.9 + 0.012);
      const rr = coatRadius(y);
      const z = COAT_Z * Math.sqrt(Math.max(0, rr * rr - x * x));
      return { at: v(x, y, z + 0.01), up: v(s * 0.6, 0.4, 0.75), size: 0.06 + 0.02 * t };
    }
    const t = (k - 0.45) / 0.55;
    const a = s * (0.5 + t * (Math.PI - 0.5));
    return { at: v(Math.sin(a) * 0.16, 1.645 + 0.07 * Math.sin(t * Math.PI * 0.5), Math.cos(a) * 0.14), up: v(Math.sin(a), 0.75, Math.cos(a) * 0.8), size: 0.085 + 0.02 * t };
  };
  const COLLAR = 16;
  for (let i = 0; i < COLLAR; i++) {
    const { at, up, size } = collarPath(i / (COLLAR - 1));
    r.add(tuft(at, size, i, up), i % 2 === 0 ? "chest" : "collarFluff");
  }
  // The coat's fluffy front edges, from the V down to the hem.
  for (let i = 0; i < 7; i++) {
    const y = 1.33 - i * 0.105;
    const at = coatPoint(y, 0.03 * Math.sin(i * 2.1), 0.012);
    r.blend(tuft(at, 0.052 + 0.008 * Math.sin(i * 1.7), 80 + i, v(0, 0.2, 1)), coatWeights);
  }
  // Fluffy hem.
  const HEM = 14;
  for (let i = 0; i < HEM; i++) {
    const a = (i / HEM) * Math.PI * 2;
    const at = coatPoint(0.64, a, 0.01);
    r.add(tuft(at, 0.075, 40 + i, v(Math.sin(a), -0.4, Math.cos(a))), i % 2 === 0 ? "coatHem" : "hemFluff");
  }

  // --- Arms: puffy fur sleeves, fluffy cuffs, slender hands with long berry nails -----------
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    const S = mirror(L_SHOULDER, s);
    const El = mirror(L_ELBOW, s);
    const Wr = mirror(L_WRIST, s);
    r.add(furPaint(sphere(S.clone().add(v(s * 0.01, 0.01, 0)), 0.115, 12, 8), 11 + s), `upperArm${L}`);
    r.add(furPaint(taperedCapsule(S, El, 0.1, 0.086, 12, 3), 12 + s), `upperArm${L}`);
    r.add(furPaint(sphere(El, 0.084, 12, 8), 13 + s), `forearm${L}`);
    const cuffAt = El.clone().lerp(Wr, 0.86);
    r.add(furPaint(taperedCapsule(El, cuffAt, 0.08, 0.098, 12, 3), 14 + s), `forearm${L}`);
    const axis = Wr.clone().sub(El).normalize();
    const ortho = new Vector3().crossVectors(axis, v(0, 0, 1)).normalize();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const dir = ortho.clone().applyAxisAngle(axis, a);
      r.add(tuft(cuffAt.clone().addScaledVector(dir, 0.085).addScaledVector(axis, 0.01), 0.048, 60 + i + (s > 0 ? 0 : 10), dir.clone().addScaledVector(axis, 0.4)), `forearm${L}`);
    }
    // Hand: wrist, a slim palm facing her thigh, four fingers (on their own bone, for fists) and a thumb.
    const hand = `hand${L}`;
    r.add(taperedCapsule(Wr.clone().add(v(0, 0.05, 0)), Wr.clone().add(v(0, -0.03, 0.003)), 0.03, 0.028, 8, 2), hand, { color: C.skin });
    r.add(blobAt(Wr.clone().add(v(0, -0.058, 0.006)), v(0.022, 0.048, 0.042), 50 + s, C.skinDark, C.skin, 2, 0.05), hand);
    for (let i = 0; i < 4; i++) {
      const z = -0.028 + i * 0.019;
      const len = [0.062, 0.078, 0.074, 0.058][i]!;
      const base = Wr.clone().add(v(s * -0.002, -0.095, z + 0.006));
      const tip = base.clone().add(v(s * -0.006, -len, 0.004));
      r.add(taperedCapsule(base, tip, 0.0115, 0.0095, 5, 2), `fingers${L}`, { color: C.skin });
      r.add(taperedCapsule(tip.clone().add(v(s * -0.004, 0.004, 0)), tip.clone().add(v(s * -0.009, -0.026, 0.001)), 0.009, 0.003, 5, 2), `fingers${L}`, { color: C.lip });
    }
    const thumbA = Wr.clone().add(v(s * -0.012, -0.045, 0.04));
    const thumbB = Wr.clone().add(v(s * -0.024, -0.095, 0.062));
    r.add(taperedCapsule(thumbA, thumbB, 0.012, 0.01, 6, 2), hand, { color: C.skin });
    r.add(taperedCapsule(thumbB, thumbB.clone().add(v(s * -0.004, -0.022, 0.006)), 0.009, 0.003, 6, 2), hand, { color: C.lip });
  }

  // Tiny gold handbag hanging in the crook of her left arm (a strap loop, a rounded body, a clasp).
  const bagAt = L_ELBOW.clone().lerp(L_WRIST, 0.38);
  const bagC = bagAt.clone().add(v(0, -0.2, 0));
  shed(paintBy(new RoundedBoxGeometry(0.17, 0.12, 0.07, 2, 0.03).translate(bagC.x, bagC.y, bagC.z), (p, out) => {
    const k = col(C.bagDark).lerp(col(C.bag), smoothstep(-0.06, 0.04, p.y - bagC.y)).lerp(col(0xfff4c4), smoothstep(0.02, 0.06, p.y - bagC.y + (p.x - bagC.x) * 0.3) * 0.6);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  }), "bag", "bag");
  shed(new RoundedBoxGeometry(0.175, 0.05, 0.076, 1, 0.02).translate(bagC.x, bagC.y + 0.045, bagC.z), "bag", "bag", { color: C.goldDark });
  shed(sphere(bagC.clone().add(v(0, 0.02, 0.042)), 0.016, 8, 6), "bag", "bag", { color: C.frame });
  shed(new TorusGeometry(0.11, 0.009, 5, 18, Math.PI).translate(bagAt.x, bagAt.y, bagAt.z), "bag", "bag", { color: C.goldDark });
  for (const s of [1, -1]) shed(taperedCapsule(bagAt.clone().add(v(s * 0.11, 0, 0)), bagC.clone().add(v(s * 0.065, 0.06, 0)), 0.009, 0.009, 5, 1), "bag", "bag", { color: C.goldDark });

  // --- Legs: slim zombie legs, a heart plaster, berry stilettos with gold heels ---------------
  for (const s of [1, -1]) {
    const L = s > 0 ? "L" : "R";
    const H = v(s * 0.1, 1.04, 0);
    const K = v(s * 0.1, 0.58, 0.02);
    const A = v(s * 0.1, 0.2, -0.02);
    r.add(taperedCapsule(H, K, 0.082, 0.056, 8, 3), `thigh${L}`, { color: C.skin });
    r.add(sphere(K, 0.056, 10, 6), `shin${L}`, { color: C.skin });
    r.add(taperedCapsule(K, A, 0.054, 0.033, 10, 3), `shin${L}`, { color: C.skin });
    r.add(blobAt(K.clone().add(v(0, -0.13, -0.022)), v(0.05, 0.11, 0.048), 70 + s, C.skinDark, C.skin, 2, 0.04), `shin${L}`);
    // Shoe.
    const foot = `foot${L}`;
    const x = s * 0.1;
    r.add(taperedCapsule(v(x, 0.21, -0.025), v(x, 0.085, 0.085), 0.034, 0.032, 8, 2), foot, { color: C.skin });
    r.add(blobAt(v(x, 0.145, -0.05), v(0.045, 0.05, 0.05), 72 + s, C.shoe, C.shoeLight, 2, 0.03), foot);
    r.add(blobAt(v(x, 0.065, 0.105), v(0.046, 0.034, 0.085), 74 + s, C.shoe, C.shoeLight, 2, 0.03, qFrom(0.55, 0, 0)), foot);
    r.add(new ConeGeometry(0.038, 0.12, 10).rotateX(Math.PI / 2).scale(1, 0.62, 1).translate(x, 0.028, 0.2), foot, { color: C.shoe });
    r.add(taperedCapsule(v(x, 0.11, -0.065), v(x, 0.012, 0.2), 0.018, 0.012, 8, 2).scale(1.9, 0.5, 1).translate(x * -0.9, 0.025, 0), foot, { color: C.sole });
    const heel = [taperedCapsule(v(x, 0.13, -0.074), v(x, 0.008, -0.086), 0.017, 0.0075, 8, 2), sphere(v(x, 0.008, -0.086), 0.009, 6, 4)];
    if (s > 0) heel.forEach((g, i) => r.add(g, foot, { color: i === 0 ? C.gold : C.sole }));
    else heel.forEach((g, i) => shed(g, "heelR", "heelR", { color: i === 0 ? C.gold : C.sole }));
  }
  // Heart plaster on her right knee.
  {
    const heart = new Shape();
    heart.moveTo(0, -0.028);
    heart.bezierCurveTo(0.034, 0, 0.032, 0.028, 0.013, 0.028);
    heart.bezierCurveTo(0.005, 0.028, 0, 0.02, 0, 0.013);
    heart.bezierCurveTo(0, 0.02, -0.005, 0.028, -0.013, 0.028);
    heart.bezierCurveTo(-0.032, 0.028, -0.034, 0, 0, -0.028);
    const hg = new ExtrudeGeometry(heart, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 6 });
    hg.rotateY(-0.25).translate(-0.1, 0.6, 0.072);
    r.add(hg, "shinR", { color: C.plaster });
  }

  // --- Sunglasses: pink cat-eye frames with rhinestones, dark lenses with a shine -------------
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const at = (g: BufferGeometry) => g.translate(s * LENS_X, LENS_Y, 0);
    const frameShape = new Shape(catEye(0.019, s));
    frameShape.holes.push(new Path(catEye(0, s)));
    const frame = new ExtrudeGeometry(frameShape, { depth: 0.02, bevelEnabled: false });
    paintBy(frame, (p, out) => {
      const k = col(C.frame).lerp(col(C.frameLight), smoothstep(0.02, 0.07, p.y) * 0.7);
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
    r.add(wrapGlasses(at(frame)), "glasses");
    const lens = new ShapeGeometry(new Shape(catEye(0.004, s)));
    paintBy(lens, (p, out) => {
      const k = col(C.lens).lerp(col(C.lensLow), smoothstep(0.02, -0.06, p.y) * 0.8);
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
    const shine = [
      taperedCapsule(v(-0.05 * s, 0.018, 0.008), v(-0.012 * s, -0.026, 0.008), 0.009, 0.007, 6, 2).scale(1, 1, 0.3),
      taperedCapsule(v(-0.012 * s, 0.024, 0.008), v(0.005 * s, 0.0, 0.008), 0.005, 0.004, 6, 2).scale(1, 1, 0.3),
    ];
    const lensParts = [wrapGlasses(at(lens.translate(0, 0, 0.007))), ...shine.map((g) => wrapGlasses(at(g)))];
    lensParts.forEach((g, j) => (s > 0 ? shed(g, "lensL", "lensL", { color: j === 0 ? 0xffffff : C.shine }) : r.add(g, "glasses", { color: j === 0 ? 0xffffff : C.shine })));
    // Rhinestones along the swept-up outer brow of the frame, a gold dot at the point.
    const rim = catEye(0.012, s);
    for (const idx of [1, 5, 6, 7, 8]) {
      const p = rim[idx]!;
      r.add(wrapGlasses(sphere(v(p.x + s * LENS_X, p.y + LENS_Y, 0.02), 0.0095, 6, 4)), "glasses", { color: C.gem });
    }
    const tip = rim[EYE_TIP]!;
    r.add(wrapGlasses(sphere(v(tip.x + s * LENS_X, tip.y + LENS_Y, 0.016), 0.014, 8, 6)), "glasses", { color: C.gold });
    // Temple arms back into the hair.
    const hinge = v(s * (LENS_X + 0.12), LENS_Y + 0.03, -0.004);
    r.add(wrapGlasses(taperedCapsule(hinge, v(s * 0.27, 0.04, -0.3), 0.008, 0.007, 5, 1)), "glasses", { color: C.frame });
    if (s < 0) {
      // A starburst crack, shown once she has taken a beating.
      const centre = v(-LENS_X - 0.02, LENS_Y + 0.01, 0.012);
      const crack = new PartBuilder();
      for (const [a, len] of [
        [0.3, 0.06],
        [1.6, 0.05],
        [2.6, 0.07],
        [4.1, 0.05],
        [5.3, 0.06],
      ] as const) {
        const end = centre.clone().add(v(Math.cos(a) * len, Math.sin(a) * len, 0));
        crack.add(taperedCapsule(centre, end, 0.0035, 0.0015, 4, 1));
      }
      r.add(wrapGlasses(crack.build()), "crack", { color: 0xf4eeff });
    }
  }
  r.add(wrapGlasses(new TorusGeometry(0.03, 0.0075, 5, 10, Math.PI).translate(0, 0.0, 0.006)), "glasses", { color: C.frame });

  // --- Hidden extras, grown in when needed -----------------------------------------------------
  // Smudged makeup: mascara running from under the shades, lipstick smeared to one side.
  for (const s of [1, -1]) {
    for (const [dx, len] of [
      [-0.02, 0.08],
      [0.025, 0.06],
    ] as const) {
      const pts = [0, 0.33, 0.66, 1].map((t) => {
        const e = onEllipsoid(HEAD_C, HEAD_R, v(s * (0.36 + dx * 3) + Math.sin(t * 5) * 0.02, -0.18 - t * len * 3.2, 0.92));
        return e.point.addScaledVector(e.normal, 0.006);
      });
      r.add(taperTube(new CatmullRomCurve3(pts), 6, 3, (t) => 0.009 * (1 - 0.4 * t)), "smudge", { color: C.smudge });
    }
  }
  r.add(placeAlong(new SphereGeometry(1, 10, 6).scale(0.05, 0.006, 0.018).rotateY(0.45), v(0.1, 1.965, 0.268), v(0.45, 0.05, 0.9)), "smudge", { color: C.lip });
  // Furious flush on the cheeks.
  for (const sx of [0.55, -0.55]) {
    const e = onEllipsoid(HEAD_C, HEAD_R, v(sx, -0.15, 0.82));
    r.add(placeAlong(new SphereGeometry(1, 10, 6).scale(0.07, 0.01, 0.05), e.point.clone().addScaledVector(e.normal, 0.003), e.normal), "flush", { color: C.flush });
  }
  // A cartoon anger mark throbbing on her wig cap, on the temple that faces the audience.
  {
    const e = onEllipsoid(HEAD_C, HEAD_R, v(0.62, 0.55, 0.5));
    const mark = new PartBuilder();
    for (let q = 0; q < 4; q++) {
      const a = Math.PI / 4 + (q * Math.PI) / 2;
      const at = (ang: number, d: number) => v(Math.cos(ang) * d, 0, Math.sin(ang) * d);
      const curve = new CatmullRomCurve3([at(a + 0.75, 0.05), at(a, 0.024), at(a - 0.75, 0.05)]);
      mark.add(taperTube(curve, 6, 4, (t) => 0.011 * (0.55 + 0.45 * Math.sin(t * Math.PI))));
    }
    r.add(placeAlong(mark.build(), e.point.clone().addScaledVector(e.normal, 0.02), e.normal), "flush", { color: C.flush });
  }
  // Steam puffs from her ears.
  for (const s of [1, -1]) {
    const at = v(s * 0.27, 2.11, 0.02);
    for (const [dx, dy, size] of [
      [0, 0, 0.06],
      [0.03, 0.06, 0.048],
    ] as const) {
      r.add(paintGradient(blobGeometry({ detail: 1, seed: 90 + dx * 100, roughness: 0.2 }), 0xc9d0dc, C.steam).applyMatrix4(new Matrix4().compose(at.clone().add(v(s * dx, dy, 0)), new Quaternion(), v(size, size, size))), s > 0 ? "steamL" : "steamR");
    }
  }
  // Dizzy stars for the faint.
  const star = starGeometry(0.075);
  for (const [i, p] of [v(0.62, 2.5, -0.02), v(-0.31, 2.5, 0.52), v(-0.31, 2.5, -0.56)].entries()) r.add(star.clone().translate(p.x, p.y, p.z), `star${i}`, { color: C.star });

  // --- Loose pieces -----------------------------------------------------------------------------
  const pieces = {} as Record<LooseKey, BufferGeometry>;
  for (const key of LOOSE_KEYS) {
    const pivot = r.pivot(key);
    pieces[key] = loose.get(key)!.build().translate(-pivot.x, -pivot.y, -pivot.z);
  }
  const fluff = new PartBuilder();
  fluff.add(tuft(v(0, 0, 0), 0.07, 1, v(0, 1, 0)));
  fluff.add(tuft(v(0.06, -0.01, 0.02), 0.055, 2, v(1, 1, 0)));
  fluff.add(tuft(v(-0.04, 0.02, -0.03), 0.05, 3, v(-1, 1, 0)));
  return { rig: r.build(), loose: pieces, fluff: fluff.build() };
}

// --- Model -----------------------------------------------------------------------------

let assets: DivaAssets | null = null;
let looseMaterial: MeshToonMaterial | null = null;

const BLINK_TIME = 0.16;
const WHITE = new Color(0xffffff);
/** Colour multiplier she fades towards as she is worn down (dusty, washed out). */
const WORN_TINT = new Color(0xcdc3bd);
/** Health fractions at which things give up (the wig is not here: it only flies off in a rage). */
const LOSE_AT = {
  bag: 0.8,
  hemFluff: 0.65,
  crack: 0.6,
  lensL: 0.4,
  smudge: 0.4,
  collarFluff: 0.3,
  heelR: 0.2,
} as const;
/** Tantrum stomps: [time as a fraction of the tantrum, foot]. */
const STOMPS: readonly (readonly [number, 0 | 1])[] = [
  [0.6, 0],
  [0.71, 1],
  [0.82, 0],
  [0.93, 1],
];
const STOMP_RAISE = 0.17;
type Fidget = "none" | "flip" | "shades" | "kiss";
const FIDGET_LENGTH: Record<Fidget, number> = { none: 0, flip: 1.15, shades: 1.35, kiss: 1.7 };

/** Something knocked loose, tumbling to the lawn. */
interface Debris {
  /** What it is, for `onDrop` ("wig", "bag", "lensL", "heelR", "fluff"). */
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
}

/** Arm pose: shoulder rotation, elbow bend and twist, wrist, and how tightly the fist is clenched. */
type Arm = [x: number, y: number, z: number, elbow: number, twist: number, wristX: number, wristZ: number, fist: number];
/** Leg pose: thigh swing and spread, knee bend, ankle. */
type Leg = [x: number, z: number, knee: number, ankle: number];

function mix<T extends number[]>(a: T, b: Readonly<T>, k: number): T {
  if (k <= 0) return a;
  for (let i = 0; i < a.length; i++) a[i] = a[i]! + (b[i]! - a[i]!) * k;
  return a;
}

const _m = new Matrix4();
const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _q2 = new Quaternion();
const _e = new Euler();

export class DivaModel extends EnemyModelBase {
  private readonly bones: Readonly<Record<string, Bone>>;
  private readonly springs: Record<"head" | "wig" | "curlL" | "curlR" | "coatHem" | "pearls" | "hairs", SpringJoint>;
  private readonly bagSwing = [new Spring(26, 3), new Spring(26, 3)] as const;
  private readonly material: MeshToonMaterial;
  private readonly hipsY: number;
  private readonly restPos: Record<"pupils" | "glasses" | "browL" | "browR" | "steamL" | "steamR", Vector3>;
  private readonly look = new Vector3();
  private readonly lookTarget = new Vector3();
  private nextLook = 1.2;
  private yaw = 0;
  private yawTarget = 0;
  private nextBlink = 1 + Math.random() * 3;
  private blinkT = -1;
  private fidget: Fidget = "none";
  private fidgetT = 0;
  private nextFidget = 2.5 + Math.random() * 3;
  private lastBite = -1;
  private prevRage = -1;
  private riseT = 0;
  private settling = false;
  private readonly lost = new Set<string>();
  private readonly grown: Record<"crack" | "smudge" | "collarFluff" | "hemFluff" | "flush" | "halo", number> = {
    crack: 0,
    smudge: 0,
    collarFluff: 1,
    hemFluff: 1,
    flush: 0,
    halo: 0,
  };
  private bagHold = 1;
  private readonly debris: Debris[] = [];
  private landed = false;
  private readonly arms: [Arm, Arm] = [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]];
  private readonly legs: [Leg, Leg] = [[0, 0, 0, 0], [0, 0, 0, 0]];

  constructor() {
    super();
    this.strideLength = 1.1;
    this.biteImpact = 0.32;
    this.biteDuration = 0.95;
    this.deathDuration = 2.6;
    this.tantrumDuration = 1.6;
    this.footSpread = 0.08;
    assets ??= buildRig();
    // Each Diva has her own material so she can flash, flush and fade alone (same shader program).
    this.material = cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    const rig = instantiateRig(assets.rig, this.material);
    rig.mesh.name = "diva";
    rig.mesh.castShadow = true;
    rig.mesh.receiveShadow = true;
    this.root.name = "the-diva";
    this.body.add(rig.mesh);
    this.bones = rig.bones;
    const b = this.bones;
    this.hipsY = b.hips!.position.y;
    this.restPos = {
      pupils: b.pupils!.position.clone(),
      glasses: b.glasses!.position.clone(),
      browL: b.browL!.position.clone(),
      browR: b.browR!.position.clone(),
      steamL: b.steamL!.position.clone(),
      steamR: b.steamR!.position.clone(),
    };
    this.springs = {
      head: new SpringJoint(b.head!, 70, 7),
      wig: new SpringJoint(b.wig!, 55, 4.5),
      curlL: new SpringJoint(b.curlL!, 45, 3),
      curlR: new SpringJoint(b.curlR!, 45, 3),
      coatHem: new SpringJoint(b.coatHem!, 45, 4.5),
      pearls: new SpringJoint(b.pearls!, 50, 3.5),
      hairs: new SpringJoint(b.hairs!, 70, 3),
    };
    for (const k of ["crack", "smudge", "flush", "halo", "steamL", "steamR"]) b[k]!.scale.setScalar(1e-4);
  }

  /** True once her wig has flown off (she is enraged). */
  get wigLost(): boolean {
    return this.lost.has("wig");
  }

  /** Accessories and fluff knocked off so far. */
  get lostPieces(): readonly string[] {
    return [...this.lost];
  }

  override rise(): void {
    super.rise();
    this.riseT = 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    const mesh = this.body.children[0] as { skeleton?: { dispose(): void } } | undefined;
    mesh?.skeleton?.dispose();
    for (const piece of this.debris) piece.mesh.removeFromParent();
    this.debris.length = 0;
    this.material.dispose();
  }

  /** A still pose: settling never starts (or freezes halfway through) a blink, a fidget or a stomp. */
  override settle(gaitPhase?: number): void {
    const blink = this.nextBlink;
    const fidget = this.nextFidget;
    this.blinkT = -1;
    this.fidget = "none";
    this.nextBlink = this.nextFidget = Number.POSITIVE_INFINITY;
    // A fixed, knowing glance towards the audience.
    this.yaw = this.yawTarget = 0.3;
    this.lookTarget.set(0.008, 0, 0);
    this.look.copy(this.lookTarget);
    // Start the wobbly bits from rest, so every settle lands on the same pose.
    for (const spring of Object.values(this.springs)) spring.reset();
    for (const spring of this.bagSwing) spring.value = spring.velocity = 0;
    this.settling = true;
    super.settle(gaitPhase);
    this.settling = false;
    this.nextBlink = blink;
    this.nextFidget = fidget;
  }

  protected override onHit(): void {
    this.springs.head.kick(-5, (Math.random() * 2 - 1) * 3);
    this.springs.wig.kick(-4, (Math.random() * 2 - 1) * 5);
    this.springs.curlL.kick(-5, 4);
    this.springs.curlR.kick(-5, -4);
    this.springs.pearls.kick(-3, 2);
    this.springs.hairs.kick(-6, 5);
    this.bagSwing[0].impulse(-4);
    this.blinkT = 0;
  }

  protected override onHealthChanged(now: number, before: number): void {
    for (const [key, threshold] of Object.entries(LOSE_AT)) {
      if (before > threshold && now <= threshold) this.lose(key);
    }
  }

  protected override onEnrage(): void {
    this.fidget = "none";
    this.shedPiece("wig");
    this.springs.head.kick(-6, 0);
    this.springs.hairs.kick(-8, 6);
    this.springs.pearls.kick(-4, 3);
  }

  protected override onDie(): void {
    this.landed = false;
    this.fidget = "none";
  }

  private lose(key: string): void {
    if (this.lost.has(key)) return;
    if (key === "bag" || key === "lensL" || key === "heelR") this.shedPiece(key);
    else if (key === "hemFluff" || key === "collarFluff") {
      this.lost.add(key);
      this.puffFluff(key);
    } else this.lost.add(key);
  }

  /** Where debris lives: the enemy's parent (the lawn) when it has one, else her own root. */
  private debrisWorld() {
    return this.root.parent ?? this.root;
  }

  private spawnDebris(key: string, mesh: Mesh, from: Matrix4, velocity: Vector3, spin: Vector3, life: number, rest: Quaternion | null, restDrop: number): void {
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
    this.debris.push({ key, mesh, velocity, spin, floor: ground + restDrop * _s.x, age: 0, bounced: false, life, scale: _s.x, rest });
  }

  /** Knocks a piece loose: it vanishes from her and tumbles to the ground. */
  private shedPiece(key: LooseKey): void {
    if (this.lost.has(key) || !assets) return;
    this.lost.add(key);
    const bone = this.bones[key]!;
    looseMaterial ??= cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    const mesh = new Mesh(assets.loose[key], looseMaterial);
    mesh.name = `lost-${key}`;
    this.root.updateMatrixWorld(true);
    const from = bone.matrixWorld.clone();
    bone.scale.setScalar(1e-4);
    // Directions in the lawn's frame: "back" is away from where she is heading.
    const world = this.debrisWorld();
    const back = v(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(_q2)).applyQuaternion(world.getWorldQuaternion(new Quaternion()).invert());
    back.y = 0;
    back.normalize();
    const side = v(-back.z, 0, back.x);
    const rnd = () => Math.random() * 2 - 1;
    const yaw = Math.random() * Math.PI * 2;
    const restDrop = (rest: Quaternion) => {
      const g = assets!.loose[key].clone().applyQuaternion(rest);
      g.computeBoundingBox();
      const drop = -g.boundingBox!.min.y;
      g.dispose();
      return drop;
    };
    if (key === "wig") {
      // Up and back over her shoulders, tumbling; it lands the right way up, like a startled poodle.
      const rest = new Quaternion().setFromAxisAngle(v(0, 1, 0), yaw);
      const vel = back.clone().multiplyScalar(1.2 + Math.random() * 0.4).addScaledVector(side, rnd() * 0.5).add(v(0, 4.3 + Math.random() * 0.5, 0));
      this.spawnDebris(key, mesh, from, vel, v(-7 - Math.random() * 2, rnd() * 5, rnd() * 2), 5.2, rest, restDrop(rest) - 0.02);
    } else if (key === "bag") {
      const rest = new Quaternion().setFromAxisAngle(v(0, 1, 0), yaw);
      const vel = back.clone().multiplyScalar(0.8).addScaledVector(side, 0.6 + Math.random() * 0.5).add(v(0, 2.2, 0));
      this.spawnDebris(key, mesh, from, vel, v(rnd() * 8, rnd() * 6, rnd() * 8), 2.6, rest, restDrop(rest));
    } else if (key === "lensL") {
      const rest = new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, yaw));
      const vel = side.clone().multiplyScalar(0.5 + Math.random() * 0.4).addScaledVector(back, 0.4).add(v(0, 1.6, 0));
      this.spawnDebris(key, mesh, from, vel, v(rnd() * 12, rnd() * 12, rnd() * 12), 2.2, rest, restDrop(rest));
    } else {
      const rest = new Quaternion().setFromEuler(new Euler(0, yaw, Math.PI / 2));
      const vel = back.clone().multiplyScalar(0.9).addScaledVector(side, rnd() * 0.6).add(v(0, 2.0, 0));
      this.spawnDebris(key, mesh, from, vel, v(rnd() * 10, rnd() * 10, rnd() * 10), 2.2, rest, restDrop(rest));
    }
  }

  /** A couple of tufts of pink fluff fly off the coat. */
  private puffFluff(key: "hemFluff" | "collarFluff"): void {
    if (!assets) return;
    looseMaterial ??= cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    this.root.updateMatrixWorld(true);
    const bone = this.bones[key]!;
    for (const [dx, dz] of [
      [0.25, 0.2],
      [-0.2, 0.25],
    ] as const) {
      const mesh = new Mesh(assets.fluff, looseMaterial);
      mesh.name = "lost-fluff";
      const from = bone.matrixWorld.clone().multiply(new Matrix4().makeTranslation(dx, key === "hemFluff" ? 0 : 0.02, dz));
      const vel = v((Math.random() * 2 - 1) * 1.2, 1.8 + Math.random(), (Math.random() * 2 - 1) * 1.2);
      this.spawnDebris("fluff", mesh, from, vel, v(Math.random() * 6, Math.random() * 6, Math.random() * 6), 1.6, null, 0.06);
    }
  }

  private updateDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]!;
      d.age += dt;
      const resting = d.bounced && d.velocity.lengthSq() < 0.05;
      if (!resting) {
        d.velocity.y -= 9.5 * dt;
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
            // First touchdown on the lawn (the wig's "flump").
            this.onDrop?.(d.key, d.mesh.getWorldPosition(new Vector3()));
            d.velocity.set(d.velocity.x * 0.35, Math.abs(d.velocity.y) * 0.28, d.velocity.z * 0.35);
            d.spin.multiplyScalar(0.3);
          } else {
            d.velocity.set(0, 0, 0);
          }
        }
      }
      // Once it has landed it settles the right way up, rocking a little.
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
    const ko = d > 0 ? 1 : 0;
    const g = f.gait;
    const s = Math.sin(g);
    const c = Math.cos(g);
    // Left heel strikes at g = 0, the right at g = π; a leg swings forward while its sin is negative (left) / positive (right).
    const swingL = Math.max(0, -s);
    const swingR = Math.max(0, s);

    // --- Rage -------------------------------------------------------------------------------
    const rt = f.rage;
    const T = f.tantrum;
    const raging = rt >= 0;
    const u = raging ? rt / T : -1;
    const tant = raging ? smoothstep(0, 0.08, rt) * (1 - smoothstep(T - 0.1, T + 0.3, rt)) * (1 - ko) : 0;
    const march = raging ? smoothstep(T - 0.15, T + 0.45, rt) * (1 - ko) : 0;
    const shock = tant * bump(u, -1, 0, 0.16, 0.24);
    const scream = tant * bump(u, 0.16, 0.24, 0.5, 0.57);
    const stomping = tant * bump(u, 0.5, 0.57, 2, 3);
    let liftL = 0;
    let liftR = 0;
    let thud = 0;
    for (const [at, foot] of STOMPS) {
      const st = at * T;
      const x = (rt - (st - STOMP_RAISE)) / STOMP_RAISE;
      if (raging && x > 0 && x < 1) {
        const l = Math.sin(Math.PI * Math.pow(x, 1.7));
        if (foot === 0) liftL = Math.max(liftL, l);
        else liftR = Math.max(liftR, l);
      }
      if (raging && rt >= st) thud = Math.max(thud, Math.exp(-(rt - st) * 13) * (rt - st < 0.4 ? 1 : 0));
      if (!this.settling && raging && this.prevRage < st && rt >= st && f.phase === "walking") {
        // STOMP: the foot slams down right now.
        this.footfall(foot, true);
        this.springs.hairs.kick(-7, foot === 0 ? 5 : -5);
        this.springs.pearls.kick(-4, foot === 0 ? 3 : -3);
        this.springs.coatHem.kick(3, foot === 0 ? -2 : 2);
        this.springs.head.kick(3, 0);
      }
    }
    if (!this.settling) this.prevRage = rt;
    liftL *= stomping;
    liftR *= stomping;
    thud *= stomping;

    // --- Eating -------------------------------------------------------------------------------
    const E = f.eat * (1 - tant);
    const bt = f.biteTime;
    const open = bt < 0 ? 0 : smoothstep(0, 0.24, bt) * (1 - smoothstep(0.27, 0.33, bt));
    const lunge = bt < 0 ? 0 : smoothstep(0.2, 0.31, bt) * (1 - smoothstep(0.42, 0.85, bt));
    const chew = bt > 0.33 ? Math.abs(Math.sin((bt - 0.33) * Math.PI * 5)) * 0.14 * Math.max(0, 1 - (bt - 0.33) / 0.4) : 0;
    const wiggle = bt > 0.33 && bt < 0.72 ? Math.sin((bt - 0.33) * 26) * 0.09 * (1 - (bt - 0.33) / 0.39) : 0;
    const dab = bt < 0 ? 0 : bump(bt, 0.6, 0.72, 0.86, 0.95);
    if (this.lastBite >= 0 && this.lastBite < this.biteImpact && bt >= this.biteImpact) {
      this.springs.head.kick(2.5, 0);
      this.springs.wig.kick(3, 2);
      this.springs.curlL.kick(4, 2);
      this.springs.curlR.kick(4, -2);
      this.springs.pearls.kick(4, 0);
    }
    this.lastBite = bt;

    // --- Defeat: a dramatic faint -----------------------------------------------------------------
    const swoon = d > 0 ? smoothstep(0, 0.12, d) : 0;
    const fallP = window01(d, 0.24, 0.18);
    const fall = fallP * fallP;
    const LAND = 0.42;
    const bounceT = window01(d, LAND, 0.13);
    const bounce = d >= LAND ? Math.sin(bounceT * Math.PI) * (1 - bounceT * 0.5) : 0;
    const heelKick = Math.sin(window01(d, 0.5, 0.15) * Math.PI);
    const sinkP = easeInOutSine(window01(d, 0.66, 0.34));
    if (d >= LAND && !this.landed) {
      this.landed = true;
      this.springs.head.kick(-6, 4);
      this.springs.wig.kick(-6, 5);
      this.springs.pearls.kick(-6, 4);
      this.springs.coatHem.kick(-4, 3);
      this.onDefeatLanded?.(this.root.getWorldPosition(new Vector3()));
    }

    // --- Fidgets: a hair flip, pushing up the shades, a kiss for the audience -----------------------
    const calm = f.phase === "walking" && !raging && ko === 0 && E < 0.2;
    if (calm && m > 0 && w > 0.5 && this.fidget === "none") {
      this.nextFidget -= dt * f.tempo;
      if (this.nextFidget <= 0) {
        const pick = Math.random();
        this.fidget = pick < 0.36 ? "flip" : pick < 0.68 ? "shades" : "kiss";
        this.fidgetT = 0;
      }
    }
    let flip = 0;
    let flick = 0;
    let shades = 0;
    let push = 0;
    let kiss = 0;
    let toLips = 0;
    let blow = 0;
    if (this.fidget !== "none") {
      this.fidgetT += dt * f.tempo;
      const ft = this.fidgetT;
      const len = FIDGET_LENGTH[this.fidget];
      const fw = bump(ft, 0, 0.2, len - 0.3, len) * (calm ? 1 : 0);
      if (this.fidget === "flip") {
        flip = fw;
        flick = bump(ft, 0.38, 0.5, 0.55, 0.85) * fw;
        if (ft - dt * f.tempo < 0.45 && ft >= 0.45) {
          this.springs.wig.kick(-3, -7);
          this.springs.curlL.kick(-4, -8);
          this.springs.curlR.kick(-4, -8);
        }
      } else if (this.fidget === "shades") {
        shades = fw;
        push = bump(ft, 0.4, 0.55, 0.75, 1.25) * fw;
      } else {
        kiss = fw;
        toLips = bump(ft, 0.15, 0.4, 0.7, 0.95) * fw;
        blow = bump(ft, 0.72, 0.95, 1.25, 1.55) * fw;
      }
      if (ft >= len || !calm) {
        this.fidget = "none";
        this.nextFidget = 2.5 + Math.random() * 4;
      }
    }

    // --- Rising: she twirls up out of the ground ---------------------------------------------------
    if (f.phase === "rising") this.riseT += dt;
    const twirl = f.phase === "rising" ? (1 - easeOutCubic(Math.min(1, this.riseT / this.riseDuration))) * Math.PI * 2 : 0;
    this.body.rotation.set(d > 0 ? -1.33 * fall + 0.1 * bounce : 0, twirl, d > 0 ? Math.sin(t * 5) * 0.07 * swoon * (1 - fall) : 0);
    if (d > 0) this.body.position.y = -1.05 * sinkP;
    this.body.position.z = -0.12 * fl + 0.2 * lunge * E - 0.04 * open * E;
    this.body.position.x = Math.sin(t * 61) * 0.012 * scream;

    // --- Legs -------------------------------------------------------------------------------------
    const hobble = this.lost.has("heelR") ? 1 - march : 0;
    const [lL, lR] = this.legs;
    // Standing: weight on the left leg, the right knee bent and crossed over (a model's pose).
    lL.splice(0, 4, -0.03, -0.04, 0.04, 0);
    lR.splice(0, 4, -0.08, 0.12, 0.16, 0.1);
    // The catwalk: legs cross onto a line, the swinging foot pointed.
    const A = 0.3;
    mix(lL, [-A * c, -0.12 + 0.11 * swingL, 0.04 + 0.62 * swingL, 0.28 * swingL], w * (1 - march));
    mix(lR, [A * c, 0.12 - 0.11 * swingR, 0.04 + 0.62 * swingR, 0.28 * swingR], w * (1 - march));
    // The power-march: feet apart, big swings, knees high.
    mix(lL, [-0.42 * c - 0.25 * swingL, 0.02, 0.08 + 0.95 * swingL, 0], w * march);
    mix(lR, [0.42 * c - 0.25 * swingR, -0.02, 0.08 + 0.95 * swingR, 0], w * march);
    // Eating: standing on the right leg, the left foot popped up behind her.
    mix(lL, [0.08, -0.02, 1.05, 0.35], E);
    mix(lR, [-0.06, 0.06, 0.05, 0], E);
    // Tantrum: braced through the scream, then stomp, stomp, stomp, stomp.
    mix(lL, [-0.95 * liftL - 0.06, 0.04, 0.2 + 1.25 * liftL + 0.12 * scream, 0], tant);
    mix(lR, [-0.95 * liftR - 0.06, -0.04, 0.2 + 1.25 * liftR + 0.12 * scream, 0], tant);
    // Ta-da: straight legs, climbing out.
    mix(lL, [0, 0, 0.05, 0.1], e * (1 - ko));
    mix(lR, [0, 0, 0.05, 0.1], e * (1 - ko));
    // The faint: knees buckle together, then her legs fly up as she topples, and one last kick.
    mix(lL, [-0.15 - 1.0 * fall, -0.1, 0.45 * (1 - fall) + 0.2, 0.4], swoon);
    mix(lR, [-0.05 - 0.7 * fall - 0.9 * heelKick, 0.06, 0.55 * (1 - fall) + 0.35 * (1 - heelKick), 0.4], swoon);

    // --- Hips ---------------------------------------------------------------------------------------
    const idle = (1 - w) * (1 - E) * (1 - tant) * (1 - ko) * (1 - e);
    const sway = 1 - march;
    const roll = 0.12 * s * w * sway + 0.11 * idle + 0.02 * Math.sin(t * 1.3) * idle * m - 0.07 * swingL * hobble * w + 0.1 * E;
    const twist = -0.15 * c * w * (1 - 0.6 * march);
    const bob = -0.028 * Math.abs(c) * w * sway - 0.05 * Math.pow(Math.abs(c), 4) * w * march;
    b.hips!.position.set(0.035 * s * w * sway + 0.025 * idle, this.hipsY + bob - 0.04 * E - 0.05 * lunge * E - 0.035 * swingL * hobble * w - (0.03 + 0.05 * thud) * tant - 0.03 * swoon * (1 - fall) - 0.04 * scream, 0);
    b.hips!.rotation.set(0.24 * E + 0.14 * lunge * E + 0.1 * march - 0.08 * scream + 0.05 * stomping, twist, roll);
    // Legs stay upright under the swaying hips.
    for (const [i, leg] of this.legs.entries()) {
      const L = i === 0 ? "L" : "R";
      b[`thigh${L}`]!.rotation.set(leg[0] - b.hips!.rotation.x, 0, leg[1] - roll * 0.9);
      b[`shin${L}`]!.rotation.x = leg[2];
      b[`foot${L}`]!.rotation.x = -(leg[0] + leg[2] + this.body.rotation.x * 0) * 0.92 + leg[3];
    }

    // --- Spine and chest: shoulders back on the runway, hunched forward in a rage, leaning in to bite --
    const slump = 0.07 * wear * (1 - march);
    b.spine!.rotation.set(
      -0.05 * w * sway + 0.2 * march + 0.12 * E + 0.24 * lunge * E - 0.1 * fl + slump - 0.18 * scream + 0.12 * stomping + 0.1 * flip - 0.08 * idle,
      0.1 * flick - 0.15 * blow,
      -0.75 * roll,
    );
    b.chest!.rotation.set(
      -0.08 * w * sway + 0.12 * march + 0.05 * E - 0.12 * open * E + 0.14 * lunge * E - 0.25 * fl + slump * 0.5 - 0.12 * scream + 0.08 * stomping - 0.1 * shock - 0.15 * swoon * (1 - fall) - 0.05 * e,
      0.18 * c * w * (1 - 0.5 * march) + 0.1 * kiss - 0.1 * shades + wiggle * 0.4,
      -0.25 * roll + 0.03 * Math.sin(t * 47) * scream,
    );

    // --- Arms ------------------------------------------------------------------------------------------
    const [aL, aR] = this.arms;
    // The free arm swings with attitude, wrist limp and flopping a beat late.
    aR.splice(0, 8, -0.36 * c * w - 0.04, 0, -0.16, -0.25 - 0.22 * Math.max(0, c) * w, 0.2, 0.4 + 0.32 * Math.sin(g + 0.9) * w, -0.2, 0.15);
    aL.splice(0, 8, 0.36 * c * w - 0.04, 0, 0.16, -0.25 - 0.22 * Math.max(0, -c) * w, -0.2, 0.4 + 0.32 * Math.sin(g + Math.PI + 0.9) * w, 0.2, 0.15);
    // The handbag rides in the crook of her left arm, forearm up, wrist dangling.
    this.bagHold = damp(this.bagHold, this.lost.has("bag") ? 0 : 1, 4, dt);
    mix(aL, [-0.2 + 0.03 * Math.sin(2 * g) * w, 0, 0.35, -1.5 + 0.06 * Math.sin(2 * g - 1) * w, -0.35, 1.05 + 0.15 * Math.sin(2 * g + 1) * w, 0.15, 0.25], this.bagHold);
    // Fidgets (right arm).
    mix(aR, [-2.5, 0, -0.42 + 0.12 * flick, -1.22 - 0.3 * flick, 1.2, -0.5 + 1.3 * flick, 0, 0.1], flip);
    mix(aR, [-2.08, 0, 0.39, -0.61 + 0.12 * push, 0.8, -0.4, 0, 0.55], shades);
    mix(aR, [-1.86, 0, 0.39, -0.92, 1.6, 0.1, 0, 0.4], toLips);
    mix(aR, [-1.45, 0, 0.75, -0.35, 0, -0.5, 0, 0.0], blow);
    // Eating: pinky-out dainty hand by her chest and a hand on her hip; greedy grab on the chomp; dab the lips after.
    mix(aR, [-0.45, 0, -0.08, -1.6, 0.3, 0.75, 0, 0.35], E);
    mix(aR, [-1.15, 0, -0.05, -0.45, 0, -0.2, 0, 0.7], lunge * E);
    mix(aR, [-1.64, 0, 0.39, -1.22, 1.6, -0.1, 0, 0.35], dab * E);
    mix(aL, [0.3, 0, 0.6, -1.25, -0.6, 0.3, 0, 0.3], E * (1 - this.bagHold));
    mix(aL, [-1.1, 0, 0.1, -0.5, 0, -0.2, 0, 0.7], lunge * E * (1 - this.bagHold));
    // Power-march: fists pumping.
    mix(aR, [-0.75 * c - 0.1, 0, -0.2, -1.5 + 0.2 * c, 0, 0.1, 0, 1], march * Math.max(w, 0.4));
    mix(aL, [0.75 * c - 0.1, 0, 0.2, -1.5 - 0.2 * c, 0, 0.1, 0, 1], march * Math.max(w, 0.4));
    // Tantrum: hands fly to her bare head; fists clenched and shaking through the scream; fists down to stomp.
    const shake = Math.sin(t * 53) * 0.07;
    mix(aR, [-2.31, 0, 0.39, -1.38, 0.4, 0.2, 0, 0.3], shock);
    mix(aL, [-2.31, 0, -0.39, -1.38, -0.4, 0.2, 0, 0.3], shock);
    mix(aR, [0.2, 0, -0.42 + shake, -0.2, 0, -0.15, 0, 1], scream);
    mix(aL, [0.2, 0, 0.42 - shake, -0.2, 0, -0.15, 0, 1], scream);
    mix(aR, [0.18, 0, -0.24 - 0.06 * thud, -0.35 + 0.15 * thud, 0, 0, 0, 1], stomping);
    mix(aL, [0.18, 0, 0.24 + 0.06 * thud, -0.35 + 0.15 * thud, 0, 0, 0, 1], stomping);
    // Ta-da!
    mix(aR, [-2.75, 0, -0.62, -0.3, 0, -0.7, 0, 0], e * (1 - ko));
    mix(aL, [-2.75, 0, 0.62, -0.3, 0, -0.7, 0, 0], e * (1 - ko));
    // The faint: the back of her hand to her brow, the other arm flung wide.
    mix(aR, [-2.75, 0, 0.39, -0.31, 0, 0.55, 0, 0.15], swoon);
    mix(aL, [-0.25 - 0.6 * fall, 0, 1.15 + 0.3 * fall, -0.35, 0, 0.7, 0, 0.1], swoon);
    for (const [i, a] of this.arms.entries()) {
      const L = i === 0 ? "L" : "R";
      const sgn = i === 0 ? 1 : -1;
      const flail = -0.4 * fl;
      b[`upperArm${L}`]!.rotation.set(a[0] + flail, a[1], a[2] + sgn * 0.15 * fl);
      b[`forearm${L}`]!.rotation.set(a[3], a[4], 0);
      b[`hand${L}`]!.rotation.set(a[5], 0, a[6]);
      b[`fingers${L}`]!.rotation.set(0.15 * a[7], 0, -sgn * 1.45 * a[7]);
    }

    // --- Head ------------------------------------------------------------------------------------------
    b.neck!.rotation.x = -0.06 * w * sway - 0.06 * E - 0.26 * march - 0.35 * scream + 0.02 * stomping - 0.12 * shock - 0.2 * fl - 0.2 * swoon - 0.08 * e;
    if (m > 0 && calm) {
      this.nextLook -= dt;
      if (this.nextLook <= 0) {
        // Mostly eyes front; now and then a glance at the audience.
        const toCamera = Math.random() < 0.45;
        this.yawTarget = toCamera ? 0.45 + Math.random() * 0.15 : (Math.random() * 2 - 1) * 0.18;
        this.lookTarget.set(toCamera ? 0.012 : (Math.random() * 2 - 1) * 0.012, (Math.random() * 2 - 1) * 0.006, 0);
        this.nextLook = 1.6 + Math.random() * 2.5;
      }
    } else if (!calm) {
      this.yawTarget = 0;
      this.lookTarget.set(0, E > 0.5 ? -0.016 : march > 0.5 ? -0.008 : 0, 0);
    }
    const yaw = this.yawTarget * (1 - kiss) + 0.6 * kiss - 0.5 * toLips - 0.25 * flip + 0.25 * swoon;
    this.yaw = damp(this.yaw, yaw, 5, dt);
    b.head!.rotation.y = this.yaw + wiggle;
    this.springs.head.update(
      dt,
      -0.1 * w * sway + 0.06 * E - 0.12 * open * E + 0.12 * lunge * E - 0.08 * march - 0.32 * scream - 0.04 * stomping - 0.12 * shock - 0.15 * flick - 0.1 * shades + 0.04 * wear - 0.2 * swoon - 0.15 * e,
      0.05 * s * w * sway + 0.04 * Math.sin(t * 0.7) * m * (1 - march) + 0.22 * flip - 0.5 * flick * 0.6 + 0.1 * kiss + 0.25 * swoon + 0.08 * idle,
    );

    // Eyes: half-lidded boredom; wide with shock, squeezed shut to scream, a glare in the march, closed in a faint.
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
    const wink = bump(this.fidgetT, 0.85, 0.95, 1.15, 1.3) * kiss;
    const closed = Math.max(blink, Math.min(1, fl * 1.5) * 0.8, scream * 0.95, swoon * 0.9);
    const lidOpen = -0.42 * shock - 0.18 * march - 0.15 * e - 0.15 * open * E + 0.12 * wear * (1 - march);
    b.lidL!.rotation.x = lidOpen + (1.0 - lidOpen) * Math.max(closed, wink);
    b.lidR!.rotation.x = lidOpen + (1.0 - lidOpen) * closed;
    this.look.set(damp(this.look.x, this.lookTarget.x, 6, dt), damp(this.look.y, this.lookTarget.y, 6, dt), 0);
    b.pupils!.position.copy(this.restPos.pupils).add(this.look);
    b.pupils!.scale.setScalar(1 - 0.35 * march + 0.1 * shock);

    // Brows: one arched in disdain; shot up in shock; a furious V in a rage.
    const angry = Math.max(march, stomping, scream * 0.8);
    const lift = 0.012 * (1 - angry) + 0.022 * shock + 0.01 * flick + 0.012 * kiss - 0.014 * angry;
    b.browL!.position.copy(this.restPos.browL).add(v(0, lift + 0.006 * (1 - angry), 0));
    b.browR!.position.copy(this.restPos.browR).add(v(0, lift - 0.006 * (1 - angry), 0));
    b.browL!.rotation.z = 0.45 * angry - 0.12 * shock;
    b.browR!.rotation.z = -0.45 * angry + 0.12 * shock;

    // Mouth: a pout; GREEDY CHOMP; a scream; "hmph!" on each stomp; gritted in the march; "oh!" in a faint.
    b.jaw!.rotation.x =
      0.02 + 0.62 * open * E + chew * E + 0.04 * E + 0.38 * shock + 0.86 * scream + 0.3 * thud + 0.06 * march + 0.08 * march * Math.max(0, Math.sin(t * 2.3)) + 0.15 * fl + 0.16 * swoon * (1 - fall) + 0.3 * e * (1 - ko) + 0.05 * flick;

    // Shades: pushed up on a fidget, crooked and slipping as she wears down, rattled by a stomp.
    const crooked = 0.16 * wear + 0.04 * thud;
    b.glasses!.position.copy(this.restPos.glasses).add(v(0, 0.022 * push - 0.025 * wear - 0.01 * thud, 0));
    b.glasses!.rotation.set(-0.06 * push, 0, crooked + 0.03 * Math.sin(t * 40) * scream);

    // --- Grown-in extras: cracks, smudges, flush, steam and stars ----------------------------------------
    const grow = (key: keyof typeof this.grown, target: number, rate = 10) => {
      this.grown[key] = damp(this.grown[key], target, rate, dt);
      b[key]!.scale.setScalar(Math.max(1e-4, this.grown[key]));
    };
    grow("crack", this.lost.has("crack") ? 1 : 0);
    grow("smudge", this.lost.has("smudge") ? 1 : 0, 4);
    grow("collarFluff", this.lost.has("collarFluff") ? 0 : 1, 14);
    grow("hemFluff", this.lost.has("hemFluff") ? 0 : 1, 14);
    grow("flush", raging && ko === 0 ? 1 : 0, 6);
    grow("halo", this.landed && d < 0.95 ? 1 - sinkP * 0.7 : 0, 8);
    if (this.grown.halo > 1e-3) {
      b.halo!.rotation.y = t * 4.2;
      for (let i = 0; i < 3; i++) b[`star${i}`]!.rotation.set(0, -b.halo!.rotation.y, t * 3);
    }
    const fume = Math.max(march, stomping, scream) * (1 - ko);
    for (const [i, key] of (["steamL", "steamR"] as const).entries()) {
      const sgn = i === 0 ? 1 : -1;
      const cyc = (t * 1.5 + i * 0.5) % 1;
      const bone = b[key]!;
      bone.position.copy(this.restPos[key]).add(v(sgn * 0.12 * cyc, 0.22 * cyc, -0.03 * cyc));
      bone.scale.setScalar(Math.max(1e-4, fume * Math.pow(Math.sin(Math.PI * cyc), 0.6) * (0.6 + 0.7 * cyc)));
    }

    // --- Colour: a pale flash on every hit, a dusty fade as she wears down, seeing red in a rage ------------
    const flash = f.hitFlash * f.hitFlash * 0.3;
    const fury = Math.max(march * (0.75 + 0.25 * Math.sin(t * 7)), tant * Math.max(scream, stomping, 0.4));
    this.material.color.copy(WHITE).lerp(WORN_TINT, wear * 0.5);
    this.material.emissive.setRGB(flash + 0.04 * wear + 0.13 * fury, flash + 0.04 * wear, flash * 0.9 + 0.035 * wear + 0.015 * fury);

    // --- Secondary motion ----------------------------------------------------------------------------------
    this.springs.wig.update(dt, 0.05 * Math.sin(2 * g - 0.8) * w + 0.05 * fl, 0.06 * s * w * sway - 0.15 * flick);
    this.springs.curlL.update(dt, 0.2 * Math.sin(2 * g - 1.3) * w - 0.2 * open * E, 0.12 * s * w + 0.3 * flick);
    this.springs.curlR.update(dt, 0.2 * Math.sin(2 * g - 1.5) * w - 0.2 * open * E, 0.12 * s * w + 0.3 * flick);
    this.springs.coatHem.update(dt, 0.08 * Math.sin(2 * g - 0.6) * w - 0.35 * Math.max(liftL, liftR) - 0.25 * swingL * march * w - 0.25 * swingR * march * w - 0.2 * E, -0.9 * roll + 0.08 * s * w);
    this.springs.pearls.update(dt, -0.1 * E + 0.1 * Math.sin(2 * g) * w - 0.25 * swoon * fall, 0.12 * s * w * sway + 0.1 * Math.sin(t * 50) * scream);
    this.springs.hairs.update(dt, -0.15 * march + 0.1 * Math.sin(2 * g) * w, 0.2 * s * w * march);

    // The handbag always hangs straight down from her arm, swinging.
    const sx = this.bagSwing[0].update(dt, 0.25 * Math.sin(2 * g - 1.2) * w);
    const sz = this.bagSwing[1].update(dt, 0.2 * s * w);
    _q.copy(b.hips!.quaternion).multiply(b.spine!.quaternion).multiply(b.chest!.quaternion).multiply(b.upperArmL!.quaternion).multiply(b.forearmL!.quaternion).invert();
    b.bag!.quaternion.copy(_q).multiply(_q2.setFromEuler(_e.set(sx, 0, sz)));
  }
}

export const DIVA: EnemySpecies = {
  id: "diva",
  name: "The Diva",
  blurb: "Struts down the lawn like it's a runway. Whatever you do, don't knock off her wig.",
  speed: 0.46,
  speedJitter: 0.06,
  fieldScale: 1.15,
  createModel: () => new DivaModel(),
  combat: {
    maxHealth: 360,
    bite: { damage: 20, interval: 1 },
    // She stands upright between bites and lunges in about 1.17 units on the chomp
    // (the Wanderer leans 1.38), so she stands a little closer: in front of a
    // Seed Blaster the chomp lands on the nozzle's tip, about 1.6 units up.
    reach: 1.25,
    body: { front: 0.5, back: 0.4, height: 2.8 },
  },
  rage: { threshold: 0.5, speed: 2.5, biteInterval: 0.7 },
  hitVolumes: [new Box3(new Vector3(-0.5, 0, -0.55), new Vector3(0.5, 3.0, 0.6))],
  portrait: {
    camera: new Vector3(2.3, 2.5, 6.6),
    target: new Vector3(0, 1.5, 0.05),
    fov: 32,
  },
};
