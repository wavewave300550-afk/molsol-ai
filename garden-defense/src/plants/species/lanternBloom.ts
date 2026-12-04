import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  type BufferGeometry,
  CatmullRomCurve3,
  Color,
  CubicBezierCurve3,
  Group,
  type Material,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  QuadraticBezierCurve3,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TubeGeometry,
  Vector3,
} from "three";
import { glowMap } from "../../economy/budArt.ts";
import { Mesher, withGlow } from "../../geometry/Mesher.ts";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { cartoon, type GlowingCartoonMaterial, glowingCartoon } from "../../render/materials.ts";
import { clamp01, easeInOutSine, easeOutBack, easeOutElastic, Spring, window01 } from "../../utils/easing.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { FlexStem } from "../parts/FlexStem.ts";
import { leafGeometry } from "../parts/leaf.ts";
import { soilMoundGeometry } from "../parts/soil.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import type { PlantMood, PlantSpecies } from "../types.ts";

/**
 * LANTERN BLOOM: a Chinese lantern plant (Alkekengi officinarum) character.
 *
 * A slender, springy stem rises from a soil mound and arches over like a
 * garden lamp post. From its tip hangs the hero: a plump, five-angled
 * lantern of papery orange calyx with raised ribs and a fine net of veins,
 * a heart-shaped dimple where the stalk goes in, a shy face and a glowing
 * berry hidden inside. Two smaller lanterns hang from side shoots: a young
 * green-gold one, and an old lace "skeleton" lantern whose berry glows
 * through its veins. Broad, softly waved leaves fan out around the base.
 *
 * Personality: a gentle, slightly shy night-light. It sways and hums to
 * itself, checks on its little lanterns, startles when zombies come near,
 * and positively beams when it gives its light away. Every few seconds it
 * glows brighter and brighter, then its lantern pops open at the bottom and
 * a Bloom bud floats out of it.
 *
 * Damage is never shown as numbers: the paper tears (light spills out of the
 * holes), the glow weakens, the colour fades to dry tan and the stem sags.
 * Defeat: the light flickers out and the lantern crumples into the soil.
 */

const C = {
  paper: 0xff7a24,
  paperLight: 0xffa64a,
  paperDeep: 0xe2461a,
  paperTop: 0xe9a23f,
  vein: 0xb93a12,
  veinFine: 0xdc5a1e,
  blush: 0xff4f73,
  berry: 0xff4a18,
  berryLight: 0xffc25a,
  mouth: 0x46150b,
  mouthInner: 0x8e2c1a,
  brow: 0x8a3210,
  lid: 0xf28330,
  lash: 0x6e2309,
  iris: 0x3d6d8e,
  young: { top: 0x9dc94b, mid: 0xe6c446, bottom: 0xf5992f, vein: 0x6a8c2c },
  lace: 0xf6c27c,
  laceDeep: 0xe08d3c,
  stemBase: 0x2e7531,
  stemTip: 0x4f9a3c,
  stemStripe: 0x74b957,
  twig: 0x4a9139,
  leaf: { base: 0x4e983b, light: 0x86c55b, vein: 0xbde28e, rim: 0x2c672e, petiole: 0x5aa046 },
  tearRim: 0xf3c086,
  tearHole: 0x5c1c0a,
} as const;

const WHITE = new Color(0xffffff);
/** Dry-lantern tan the paper fades to as the plant is eaten. */
const WILT_PAPER = new Color(0xe8c9a0);
const WILT_FOLIAGE = new Color(0xf0c873);
const WILT_GLOW = new Color(0x3a2a04);
const LID_GLOW = new Color(0xff9a3c);
/** The light inside the lanterns: warm gold, so lit orange paper turns amber instead of pale. */
const LIGHT = new Color(0xffa43a);
const _paperTint = new Color();

// --- The lantern surface -------------------------------------------------------

interface LanternShape {
  /** Stalk-to-tip length and widest radius. */
  readonly length: number;
  readonly radius: number;
  /** Angle (from +X towards +Z around the hanging axis) of the first primary rib. */
  readonly rib0: number;
}

/** Five primary ribs: the lantern's angles. */
const RIBS = 5;
const PANEL = (Math.PI * 2) / RIBS;

/** How drawn-out the lantern's point is (1 = a plain cone, more = a finer, slightly flared tip). */
const TIP = 1.15;
/** Widest radius of the unit teardrop, so `radius` is the real widest radius. */
const TEARDROP_MAX = (() => {
  let max = 0;
  for (let i = 0; i <= 400; i++) {
    const a = (Math.PI * i) / 400;
    max = Math.max(max, Math.sin(a) * Math.pow(Math.cos(a / 2), TIP));
  }
  return max;
})();

/**
 * Profile of a hanging lantern: s = 0 at the stalk (deep in the heart-shaped
 * dimple) to s = 1 at the pointed tip. A teardrop: round shoulders, widest
 * about a third of the way down, then tapering to a point.
 */
function profile(s: number, shape: LanternShape): { r: number; y: number } {
  const a = Math.PI * s;
  const r = (shape.radius / TEARDROP_MAX) * Math.sin(a) * Math.pow(Math.max(0, Math.cos(a / 2)), TIP);
  const dimple = 1 - smoothstep(0, 0.2, s);
  const y = (-shape.length * (1 - Math.cos(a))) / 2 - 0.15 * shape.length * dimple * dimple;
  return { r, y };
}

/** A point on the closed lantern: rounded pentagon section, raised ribs, a faint groove mid-face. */
function lanternPoint(s: number, theta: number, shape: LanternShape, out: Vector3): Vector3 {
  const { r, y } = profile(s, shape);
  const pent = Math.cos(RIBS * (theta - shape.rib0));
  const mask = Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, s * 1.04))));
  let rr = r * (1 + 0.095 * pent * mask);
  rr += shape.radius * (0.03 * Math.pow(Math.max(0, pent), 36) - 0.008 * Math.pow(Math.max(0, -pent), 60)) * mask;
  return out.set(rr * Math.cos(theta), y, rr * Math.sin(theta));
}

const _a = new Vector3();
const _b = new Vector3();
const _ds = new Vector3();
const _dt = new Vector3();

/** Outward surface normal by finite differences (continuous across panel seams). */
function surfaceNormal(fn: (s: number, theta: number, out: Vector3) => Vector3, s: number, theta: number, out: Vector3): Vector3 {
  const e = 1e-3;
  const sc = Math.min(0.996, Math.max(0.004, s));
  fn(Math.min(1, sc + e), theta, _a);
  fn(Math.max(0, sc - e), theta, _b);
  _ds.subVectors(_a, _b);
  fn(sc, theta + e, _a);
  fn(sc, theta - e, _b);
  _dt.subVectors(_a, _b);
  out.crossVectors(_dt, _ds);
  if (out.lengthSq() < 1e-14) return out.set(0, s < 0.5 ? 1 : -1, 0);
  return out.normalize();
}

/** Signed angle from the nearest primary rib, as a fraction of half a panel (0 on a rib, ±1 mid-face). */
function ribOffset(theta: number, shape: LanternShape): number {
  let d = (theta - shape.rib0) / PANEL;
  d -= Math.round(d);
  return d * 2;
}

// --- The hero lantern -----------------------------------------------------------

const MAIN: LanternShape = { length: 0.64, radius: 0.28, rib0: 0 };
/** Where the face looks, around the hanging axis: mostly towards the player, a little up the lane. */
const FACE_THETA = 1.3;
/** The lantern lifts its face on its stalk (radians), so it reads from the high game camera. */
const FACE_TILT = 0.26;
(MAIN as { rib0: number }).rib0 = FACE_THETA + PANEL / 2;
/** The lantern hangs this far below the stem tip (room for its stalk). */
const HANG = 0.05;
/** Lobes split open below this point when the lantern releases its light. */
const SPLIT = 0.7;
const OPEN_ANGLE = 0.55;
const EYE_S = 0.4;
const EYE_DELTA = 0.32;
const EYE_RADIUS = 0.082;
const MOUTH_S = 0.565;
const BROW_S = 0.285;
const ROWS = 56;
const COLS_PER_PANEL = 20;
/** Lantern-space height of its middle (breathing and squash scale about here). */
const CENTER_Y = -HANG - 0.3;

function mainPoint(s: number, theta: number, out: Vector3): Vector3 {
  return lanternPoint(s, theta, MAIN, out).setY(out.y - HANG);
}

const _hinge = new Vector3();
const _axis = new Vector3();
const _q = new Quaternion();

/**
 * Where a point on lobe `rib` goes when the lantern is fully open: the five
 * points of the tip part and curl outward like the lip of a bell, so the
 * lantern blooms into a little star and its glowing berry peeks out.
 */
function openPoint(s: number, theta: number, rib: number, out: Vector3): Vector3 {
  mainPoint(s, theta, out);
  if (s <= SPLIT) return out;
  mainPoint(SPLIT, rib, _hinge);
  _axis.set(-Math.sin(rib), 0, Math.cos(rib));
  const t = (s - SPLIT) / (1 - SPLIT);
  // A gradual outward curl, strongest at the points.
  _q.setFromAxisAngle(_axis, OPEN_ANGLE * Math.pow(t, 0.75));
  return out.sub(_hinge).applyQuaternion(_q).add(_hinge);
}

/** Paper colour and glow at a point of the hero lantern. */
function paperAt(s: number, theta: number, out: Color): number {
  const w = ribOffset(theta, MAIN);
  const aw = Math.abs(w);
  // Golden near the stalk, vivid orange body, deeper red-orange at the tip; lighter mid-face where it bulges.
  out.set(C.paperTop).lerp(_c1.set(C.paper), smoothstep(0.02, 0.24, s));
  out.lerp(_c1.set(C.paperLight), 0.32 * smoothstep(0.35, 0.95, aw) * Math.sin(Math.PI * Math.min(1, s * 1.1)));
  out.lerp(_c1.set(C.paperDeep), 0.55 * smoothstep(0.62, 1, s));
  // Keep the face clean: veins fade around the eyes and mouth.
  let dTheta = theta - FACE_THETA;
  dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
  const face = Math.exp(-((dTheta / 0.62) ** 2) - ((s - 0.47) / 0.2) ** 2);
  const ends = smoothstep(0.03, 0.14, s) * (1 - smoothstep(0.93, 1, s));
  // Veins: raised primary ribs, a fine line mid-face and delicate chevrons between, like a leaf's.
  const rib = smoothstep(0.88, 0.99, 1 - aw);
  const mid = smoothstep(0.94, 0.995, aw) * 0.5;
  const chevron = smoothstep(0.9, 0.985, Math.abs(Math.cos(Math.PI * (s * 5 - aw * 1.1)))) * smoothstep(0.12, 0.3, aw) * (1 - smoothstep(0.8, 0.95, aw)) * 0.4;
  const vein = Math.min(1, Math.max(rib, mid, chevron)) * ends * (1 - 0.85 * face);
  out.lerp(_c1.set(rib > 0.5 ? C.vein : C.veinFine), vein * 0.85);
  // Rosy cheeks just outside and below the eyes.
  for (const side of [-1, 1]) {
    let d = theta - (FACE_THETA + side * 0.52);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const blush = Math.exp(-((d / 0.17) ** 2) - ((s - 0.52) / 0.05) ** 2);
    out.lerp(_c1.set(C.blush), blush * 0.55);
  }
  // Light passes the thin paper; veins and the thick top let less through.
  const top = 0.45 + 0.55 * smoothstep(0.04, 0.2, s);
  return (0.78 + 0.22 * aw) * top * (1 - 0.7 * vein);
}

const _c1 = new Color();
const _c2 = new Color();
const _p = new Vector3();
const _n = new Vector3();
const _op = new Vector3();
const _on = new Vector3();

/** The hero lantern: five panels (lobes) with seams mid-face, so they can open; plus face, berry and stalk. */
function buildMainLantern(eyes: CartoonEyes, eyeFrame: Matrix4): BufferGeometry {
  // Morph 0: lobes open. Morph 1: mouth "o".
  const m = new Mesher(2);
  const c = new Color();
  for (let k = 0; k < RIBS; k++) {
    const rib = MAIN.rib0 + k * PANEL;
    const start = m.vertexCount;
    for (let i = 0; i <= ROWS; i++) {
      const s = i / ROWS;
      for (let j = 0; j <= COLS_PER_PANEL; j++) {
        const theta = rib - PANEL / 2 + (j / COLS_PER_PANEL) * PANEL;
        mainPoint(s, theta, _p);
        surfaceNormal(mainPoint, s, theta, _n);
        const glow = paperAt(s, theta, c);
        openPoint(s, theta, rib, _op);
        surfaceNormal((ss, tt, out) => openPoint(ss, tt, rib, out), s, theta, _on);
        m.vertex(_p, _n, c, glow, [
          { position: _op, normal: _on },
          { position: _p, normal: _n },
        ]);
      }
    }
    const cols = COLS_PER_PANEL + 1;
    for (let i = 0; i < ROWS; i++) {
      for (let j = 0; j < COLS_PER_PANEL; j++) {
        const a = start + i * cols + j;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        m.triangle(a, b, d).triangle(b, e, d);
      }
    }
  }

  // Eyes (whites) and gentle brows that lift at the inner ends: a kind, slightly worried look.
  m.add(eyes.scleraGeometry, { matrix: eyeFrame, glow: 0 });
  for (const side of [-1, 1]) {
    const theta = FACE_THETA + side * EYE_DELTA;
    mainPoint(BROW_S, theta, _p);
    surfaceNormal(mainPoint, BROW_S, theta, _n);
    const along = new Vector3(-Math.sin(theta), 0, Math.cos(theta));
    const up = new Vector3().crossVectors(_n, along).normalize();
    const basis = new Matrix4().makeBasis(along, up, _n.clone());
    const tilt = new Matrix4().makeRotationZ(side * 0.32);
    const brow = new SphereGeometry(1, 12, 8);
    brow.scale(0.05, 0.013, 0.012);
    m.add(brow, { matrix: new Matrix4().setPosition(_p.clone().addScaledVector(_n, 0.006)).multiply(basis).multiply(tilt), color: C.brow, glow: 0.12 });
  }

  // Mouth: a small smile that can round into an "o" (morph 1).
  addMouth(m);

  // The berry inside: only seen when the lobes open, glowing hot.
  const berry = new SphereGeometry(0.115, 22, 16);
  const berryAt = profile(0.62, MAIN).y - HANG + 0.03;
  const bc = berry.attributes.position!;
  const berryColors = new Float32Array(bc.count * 3);
  for (let i = 0; i < bc.count; i++) {
    c.set(C.berry).lerp(_c2.set(C.berryLight), smoothstep(-0.02, 0.11, bc.getY(i)) * 0.55);
    berryColors.set([c.r, c.g, c.b], i * 3);
  }
  berry.setAttribute("color", new BufferAttribute(berryColors, 3));
  m.add(berry, { matrix: new Matrix4().makeTranslation(0, berryAt, 0), glow: 2.3 });

  // The stalk, curving down into the heart-shaped dimple.
  const dimple = profile(0, MAIN).y - HANG;
  const stalkCurve = new QuadraticBezierCurve3(new Vector3(0, 0.02, 0), new Vector3(0.035, (dimple + 0.02) / 2, 0), new Vector3(0, dimple + 0.01, 0));
  m.add(new TubeGeometry(stalkCurve, 8, 0.024, 7, false), { color: C.stemTip, glow: 0 });
  const knot = new SphereGeometry(0.03, 10, 8);
  m.add(knot, { matrix: new Matrix4().makeTranslation(0, dimple + 0.012, 0), color: C.twig, glow: 0 });
  return m.build();
}

/** Mouth strip on the surface: a thin smile (base) and a round "o" (morph 1). */
function addMouth(m: Mesher): void {
  const N = 14;
  const c = new Color();
  const top: number[] = [];
  const bottom: number[] = [];
  const at = (s: number, delta: number, outP: Vector3, outN: Vector3) => {
    const theta = FACE_THETA + delta;
    mainPoint(s, theta, outP);
    surfaceNormal(mainPoint, s, theta, outN);
    outP.addScaledVector(outN, 0.0045);
  };
  const smileTop = new Vector3();
  const smileTopN = new Vector3();
  const oP = new Vector3();
  const oN = new Vector3();
  for (let j = 0; j <= N; j++) {
    const phi = (Math.PI * j) / N;
    const f = -Math.cos(phi);
    // Smile: a crescent dipping in the middle, thicker at its centre.
    const centre = MOUTH_S + 0.02 * (1 - f * f);
    const half = (0.009 * Math.pow(1 - f * f, 0.7) + 0.0015) / 1;
    // "o": an upright oval.
    const oDelta = -0.062 * Math.cos(phi);
    const oHalf = 0.04 * Math.sin(phi);
    for (const [row, list, sign] of [
      ["top", top, -1],
      ["bottom", bottom, 1],
    ] as const) {
      at(centre + sign * half, f * 0.11, smileTop, smileTopN);
      at(MOUTH_S + 0.018 + sign * oHalf, oDelta, oP, oN);
      c.set(row === "top" ? C.mouth : C.mouthInner);
      list.push(
        m.vertex(smileTop, smileTopN, c, 0, [
          { position: smileTop, normal: smileTopN },
          { position: oP, normal: oN },
        ]),
      );
    }
  }
  for (let j = 0; j < N; j++) {
    m.triangle(top[j]!, top[j + 1]!, bottom[j]!).triangle(top[j + 1]!, bottom[j + 1]!, bottom[j]!);
  }
}

/** Where the paper tears as the plant is eaten, front-most first (as the camera sees it). */
const TEARS = [
  { s: 0.3, delta: 0.95, size: 1 },
  { s: 0.6, delta: -0.88, size: 0.9 },
  { s: 0.22, delta: -0.66, size: 0.75 },
  { s: 0.55, delta: 1.25, size: 0.95 },
] as const;

/**
 * Torn patches: ragged holes with a scorched-brown paper rim and the lantern's
 * light pouring out of them. All in one geometry, revealed one by one with
 * the draw range. Returns the index count after each tear.
 */
function buildTears(): { geometry: BufferGeometry; ends: number[] } {
  const m = new Mesher();
  const ends: number[] = [];
  const c = new Color();
  let indexCount = 0;
  TEARS.forEach((tear, k) => {
    const ring = new RingGeometry(0.001, 1, 24, 3);
    const pos = ring.attributes.position!;
    const index = ring.index!;
    const base = m.vertexCount;
    const r = profile(tear.s, MAIN).r;
    for (let i = 0; i < pos.count; i++) {
      const u0 = pos.getX(i);
      const v0 = pos.getY(i);
      const rho = Math.hypot(u0, v0);
      const phi = Math.atan2(v0, u0);
      // Ragged, torn edge.
      const edge = 1 + 0.22 * (valueNoise3(Math.cos(phi) * 2.2, Math.sin(phi) * 2.2, k * 3.1, 9) - 0.5) + 0.1 * Math.cos(phi * 5 + k);
      const size = 0.055 * tear.size;
      const s = tear.s + (v0 * edge * size) / (MAIN.length * 0.85);
      const theta = FACE_THETA + tear.delta + (u0 * edge * size) / r;
      mainPoint(s, theta, _p);
      surfaceNormal(mainPoint, s, theta, _n);
      _p.addScaledVector(_n, 0.005 - 0.004 * (1 - rho * rho));
      const rim = smoothstep(0.55, 0.8, rho);
      c.set(C.tearHole).lerp(_c1.set(C.tearRim), rim);
      m.vertex(_p, _n, c, 2.4 * (1 - rim) + 0.3 * rim);
    }
    for (let i = 0; i < index.count; i += 3) m.triangle(base + index.getX(i), base + index.getX(i + 1), base + index.getX(i + 2));
    indexCount += index.count;
    ends.push(indexCount);
  });
  return { geometry: m.build(), ends };
}

// --- The little lanterns ------------------------------------------------------------

const YOUNG: LanternShape = { length: 0.25, radius: 0.105, rib0: 0.4 };
const LACE: LanternShape = { length: 0.3, radius: 0.125, rib0: 0.9 };

/** The little stalk from a small lantern's attachment point (origin) down into its dimple. */
function addPedicel(m: Mesher, shape: LanternShape): void {
  const dimple = -0.03 + profile(0, shape).y;
  const curve = new QuadraticBezierCurve3(new Vector3(0, 0.005, 0), new Vector3(0.012, dimple * 0.5, 0), new Vector3(0, dimple + 0.006, 0));
  m.add(new TubeGeometry(curve, 6, 0.0095, 6, false), { color: C.twig, glow: 0 });
  m.add(new SphereGeometry(0.016, 8, 6), { matrix: new Matrix4().makeTranslation(0, dimple + 0.006, 0), color: C.twig, glow: 0 });
}

/** A young, still green-gold closed lantern hanging from its attachment point (origin). */
function youngLanternGeometry(): BufferGeometry {
  const m = new Mesher();
  const rows = 22;
  const cols = RIBS * 6;
  const c = new Color();
  for (let i = 0; i <= rows; i++) {
    const s = i / rows;
    for (let j = 0; j <= cols; j++) {
      const theta = (j / cols) * Math.PI * 2;
      lanternPoint(s, theta, YOUNG, _p);
      _p.y -= 0.03;
      surfaceNormal((ss, tt, out) => lanternPoint(ss, tt, YOUNG, out), s, theta, _n);
      const aw = Math.abs(ribOffset(theta, YOUNG));
      c.set(C.young.top).lerp(_c1.set(C.young.mid), smoothstep(0.05, 0.5, s)).lerp(_c1.set(C.young.bottom), smoothstep(0.5, 1, s));
      const vein = Math.max(smoothstep(0.8, 0.98, 1 - aw), smoothstep(0.85, 0.99, Math.abs(Math.cos(Math.PI * (s * 4 - aw)))) * 0.4);
      c.lerp(_c1.set(C.young.vein), vein * 0.5 * smoothstep(0.04, 0.2, s));
      m.vertex(_p, _n, c, (0.5 + 0.2 * aw) * (1 - 0.6 * vein) * smoothstep(0.02, 0.25, s));
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j;
      m.triangle(a, a + 1, a + cols + 1).triangle(a + 1, a + cols + 2, a + cols + 1);
    }
  }
  addPedicel(m, YOUNG);
  return m.build();
}

/**
 * An old "skeleton" lantern: the paper has weathered away to a lace of veins,
 * and its berry glows through the gaps.
 */
function laceLanternGeometry(): BufferGeometry {
  const m = new Mesher();
  const point = (s: number, theta: number) => lanternPoint(s, theta, LACE, new Vector3()).setY(lanternPoint(s, theta, LACE, _a).y - 0.03);
  const strand = (points: Vector3[], radius: number, color: number, glow: number) => {
    if (points.length < 2) return;
    const curve = new CatmullRomCurve3(points);
    m.add(new TubeGeometry(curve, Math.max(4, points.length * 2), radius, 4, false), { color, glow });
  };
  for (let k = 0; k < RIBS; k++) {
    const rib = LACE.rib0 + k * PANEL;
    // Primary rib and the mid-face vein.
    strand(Array.from({ length: 12 }, (_, i) => point(0.06 + (0.92 * i) / 11, rib)), 0.0065, C.laceDeep, 0.35);
    strand(Array.from({ length: 12 }, (_, i) => point(0.1 + (0.86 * i) / 11, rib + PANEL / 2)), 0.004, C.lace, 0.5);
    // Chevron net veins from the rib down to the mid-face line, both sides.
    for (const side of [-1, 1]) {
      for (const s0 of [0.2, 0.38, 0.56, 0.73]) {
        const pts = Array.from({ length: 5 }, (_, i) => {
          const w = i / 4;
          return point(Math.min(0.97, s0 + w * 0.16), rib + side * w * (PANEL / 2));
        });
        strand(pts, 0.0035, C.lace, 0.5);
      }
    }
  }
  const berry = new SphereGeometry(0.055, 14, 10);
  const c = new Color(C.berry);
  m.add(berry, { matrix: new Matrix4().makeTranslation(0, profile(0.58, LACE).y - 0.03, 0), color: c, glow: 2.6 });
  addPedicel(m, LACE);
  return m.build();
}

// --- Leaves and foliage ---------------------------------------------------------------

function lanternLeaf(length: number, width: number, seed: number): BufferGeometry {
  return leafGeometry({
    length,
    width,
    petiole: 0.08,
    lobe: 0.05,
    waves: 3,
    waveDepth: 0.05,
    arch: 0.14,
    droop: 0.26,
    cup: 0.16,
    ruffle: 0.022,
    veins: 5,
    seed,
    colors: C.leaf,
  });
}

function buildFoliageGeometry(variant: number): BufferGeometry {
  const rng = new Random(1300 + variant * 23);
  const b = new PartBuilder({ sway: true });
  // Broad leaves fanning out from the base; the front stays open under the lantern.
  const leaves = [
    { az: Math.PI + 0.25, len: 0.56, wid: 0.38 },
    { az: 2.2, len: 0.5, wid: 0.34 },
    { az: -2.35, len: 0.52, wid: 0.35 },
    { az: 0.85, len: 0.46, wid: 0.32 },
    { az: -0.75, len: 0.44, wid: 0.3 },
  ];
  leaves.forEach((l, i) => {
    const geometry = lanternLeaf(l.len * rng.range(0.94, 1.06), l.wid * rng.range(0.94, 1.06), variant * 5 + i);
    const m = new Matrix4()
      .makeRotationY(l.az + rng.range(-0.12, 0.12))
      .multiply(new Matrix4().makeTranslation(0.05, 0.08, 0))
      .multiply(new Matrix4().makeRotationZ(rng.range(0.3, 0.45)))
      .multiply(new Matrix4().makeRotationX(rng.range(-0.18, 0.18)));
    b.add(geometry, { matrix: m, sway: 0.08 });
  });
  return b.build();
}

// --- Stem ------------------------------------------------------------------------------

/** A springy stem that rises, leans back, then arches forward like a lamp post. */
const STEM_POINTS = [
  new Vector3(-0.1, 0.02, -0.05),
  new Vector3(-0.2, 0.42, -0.09),
  new Vector3(-0.19, 0.86, -0.07),
  new Vector3(-0.07, 1.19, -0.02),
  new Vector3(0.12, 1.33, 0.01),
  new Vector3(0.3, 1.29, 0.03),
];

const stemRadius = (t: number) => (0.043 + (0.027 - 0.043) * t) * (1 + 0.22 * Math.exp(-(((t - 0.36) / 0.035) ** 2)) + 0.2 * Math.exp(-(((t - 0.6) / 0.035) ** 2)));

/** Where the side shoots leave the stem and where their lanterns hang. */
const YOUNG_AT = { t: 0.36, hang: new Vector3(-0.47, 0.6, 0.16) };
const LACE_AT = { t: 0.6, hang: new Vector3(-0.46, 1.02, -0.24) };

function createStem(material: Material): FlexStem {
  return new FlexStem({
    cacheKey: "lantern-bloom",
    points: STEM_POINTS,
    radius: stemRadius,
    colors: { base: C.stemBase, tip: C.stemTip, stripe: C.stemStripe },
    material,
    extraAttributes: { glow: 0 },
    decorate: ({ builder, frameAt, skin }) => {
      // Side shoots: short crooks that arch out and end pointing straight down, each with a small lantern.
      for (const [at, lantern] of [
        [YOUNG_AT, youngLanternGeometry()],
        [LACE_AT, laceLanternGeometry()],
      ] as const) {
        const f = frameAt(at.t);
        const start = f.point.clone();
        const out = at.hang.clone().sub(start).setY(0).normalize();
        const curve = new CubicBezierCurve3(
          start,
          start.clone().addScaledVector(out, 0.1).add(new Vector3(0, 0.1, 0)),
          at.hang.clone().add(new Vector3(0, 0.13, 0)),
          at.hang.clone(),
        );
        const twig = new TubeGeometry(curve, 12, 0.011, 6, false);
        builder.add(skin(at.t, withGlow(twig, 0)), { color: C.twig });
        const knot = new SphereGeometry(0.017, 8, 6);
        knot.translate(start.x, start.y, start.z);
        builder.add(skin(at.t, withGlow(knot, 0)), { color: C.twig });
        const placed = lantern.clone();
        placed.translate(at.hang.x, at.hang.y, at.hang.z);
        builder.add(skin(at.t, placed));
      }
      // Two leaves on the stem, reaching back so they never cover the face.
      for (const [t, dir, len, seed] of [
        [0.5, new Vector3(0.55, 0.25, -0.8), 0.4, 31],
        [0.76, new Vector3(-0.75, 0.3, -0.58), 0.34, 32],
      ] as const) {
        const f = frameAt(t);
        const dirX = dir.clone().normalize();
        const up = new Vector3(0, 1, 0).addScaledVector(dirX, -dirX.y).normalize();
        const basis = new Matrix4().makeBasis(dirX, up, new Vector3().crossVectors(dirX, up));
        basis.setPosition(f.point.clone().addScaledVector(dirX, f.radius * 0.6));
        builder.add(skin(t, withGlow(lanternLeaf(len, len * 0.66, seed), 0)), { matrix: basis });
      }
    },
  });
}

// --- Shared assets ------------------------------------------------------------------------

interface SharedAssets {
  lantern: BufferGeometry;
  tears: { geometry: BufferGeometry; ends: number[] };
  soil: BufferGeometry;
  foliage: BufferGeometry[];
  eyes: CartoonEyes;
  eyeFrame: Matrix4;
  materials: { soil: MeshToonMaterial; foliage: MeshToonMaterial };
}

let shared: SharedAssets | null = null;

const MATERIALS = {
  foliage: () => cartoon({ vertexColors: true, wind: "attribute", doubleSided: true, rim: 0.22 }),
};

/** Eye centres in the eye frame (x towards the face, z across it). */
function eyeCenters(): Vector3[] {
  return [-1, 1].map((side) => {
    const theta = FACE_THETA + side * EYE_DELTA;
    mainPoint(EYE_S, theta, _p);
    surfaceNormal(mainPoint, EYE_S, theta, _n);
    const p = _p.clone().addScaledVector(_n, -EYE_RADIUS * 0.35);
    // Into the eye frame: rotate by +FACE_THETA about Y (the frame is turned by -FACE_THETA).
    const local = p.applyAxisAngle(new Vector3(0, 1, 0), FACE_THETA);
    return local;
  });
}

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = { soil: cartoon({ vertexColors: true, rim: 0.1 }), foliage: MATERIALS.foliage() };
  const centers = eyeCenters();
  // Both eyes must share x and y in the frame; average out rounding.
  const x = (centers[0]!.x + centers[1]!.x) / 2;
  const y = (centers[0]!.y + centers[1]!.y) / 2;
  centers.forEach((c) => c.set(x, y, c.z));
  const eyes = new CartoonEyes(
    { centers, radius: EYE_RADIUS, faceAngle: 0.16, lid: C.lid, lash: C.lash, iris: C.iris },
    cartoon({ vertexColors: true }),
  );
  const eyeFrame = new Matrix4().makeRotationY(-FACE_THETA);
  shared = {
    lantern: buildMainLantern(eyes, eyeFrame),
    tears: buildTears(),
    soil: soilMoundGeometry({ seed: 91 }),
    foliage: [0, 1, 2].map(buildFoliageGeometry),
    eyes,
    eyeFrame,
    materials,
  };
  return shared;
}

// --- Model ---------------------------------------------------------------------------------

/** Glances, in model space: the player, the lane, the sky, its little lanterns, the soil. */
const LOOKS: readonly Vector3[] = [
  new Vector3(0.25, 0.55, 1),
  new Vector3(1, 0.1, 0.25),
  new Vector3(0.3, 1, 0.45),
  new Vector3(-1, -0.25, 0.35),
  new Vector3(0.35, -0.55, 0.75),
];

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.9, happy: 0.3, focused: 1, surprised: 1, hurt: 0.08 };
/** Roughly where the eyes are in model space (for gazing at a threat). */
const HEAD = new Vector3(0.38, 1.0, 0.3);
const GROW_SECONDS = 1.3;
const _look = new Vector3();
const _toEyes = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), FACE_THETA);

export class LanternBloomModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly foliage: Mesh;
  private readonly stem: FlexStem;
  private readonly pivot = new Group();
  private readonly body = new Group();
  private readonly lantern: Mesh;
  private readonly tears: Mesh;
  private readonly tearEnds: readonly number[];
  private readonly eyes: CartoonEyes;
  private readonly halo: Sprite;
  private readonly paper: GlowingCartoonMaterial;
  private readonly stemMaterial: GlowingCartoonMaterial;
  private readonly lidMaterial: MeshToonMaterial;
  private readonly haloMaterial: SpriteMaterial;
  private foliageOwn: MeshToonMaterial | null = null;
  private readonly swingX = new Spring(22, 2.4);
  private readonly swingZ = new Spring(22, 2.4);
  private nextLook = 1.5;
  private eyesAwake = true;
  private hurtFlash = 0;
  private nextHum = 5 + Math.random() * 6;
  private humTime = -1;
  private hello = 0;
  /** Current glow, for tests and the production effects (1 ≈ bright). */
  glow = 0;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.deathDuration = 1.5;
    this.releaseDelay = 0.3;
    this.releaseDuration = 1.4;
    const a = assets();
    this.root.name = "lantern-bloom";

    // Per-plant materials: each lantern glows on its own schedule.
    this.paper = glowingCartoon({ rim: 0.3, doubleSided: true });
    this.paper.emissive.copy(LIGHT);
    this.stemMaterial = glowingCartoon({ rim: 0.3, doubleSided: true });
    this.stemMaterial.emissive.copy(LIGHT);
    this.lidMaterial = cartoon({ vertexColors: true, rim: 0.3 });
    this.haloMaterial = new SpriteMaterial({
      map: glowMap(),
      color: 0xff9d3c,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    this.foliage = new Mesh(a.foliage[variant % a.foliage.length]!, a.materials.foliage);
    this.foliage.name = "foliage";
    this.foliage.castShadow = false;
    this.foliage.receiveShadow = true;

    this.stem = createStem(this.stemMaterial);
    this.stem.mesh.castShadow = true;
    this.stem.mesh.receiveShadow = true;

    // The hero lantern hangs from the stem tip: pivot (swing) → body (breath, squash) → inner (lantern space).
    this.body.position.y = CENTER_Y;
    const inner = new Group();
    inner.position.y = -CENTER_Y;
    this.lantern = new Mesh(a.lantern, this.paper);
    this.lantern.name = "lantern";
    this.lantern.castShadow = true;
    this.lantern.receiveShadow = true;
    this.lantern.morphTargetInfluences = [0, 0];
    const tearGeometry = a.tears.geometry.clone();
    tearGeometry.setDrawRange(0, 0);
    this.tears = new Mesh(tearGeometry, this.paper);
    this.tears.name = "tears";
    this.tears.visible = false;
    this.tearEnds = a.tears.ends;
    this.eyes = CartoonEyes.from(a.eyes, this.lidMaterial);
    const eyeFrame = new Group();
    eyeFrame.name = "eyes";
    eyeFrame.rotation.y = -FACE_THETA;
    eyeFrame.add(this.eyes.pupils, this.eyes.lidPivot);
    // Energy comes out of the tip when the lobes open; bites land on its front.
    const tip = new Object3D();
    tip.name = "release-point";
    tip.position.set(0, profile(1, MAIN).y - HANG + 0.02, 0);
    this.produceMarker = tip;
    const front = new Object3D();
    front.name = "bite-point";
    front.position.set(MAIN.radius * 0.95, CENTER_Y + 0.02, 0.04);
    this.muzzleMarker = front;
    this.halo = new Sprite(this.haloMaterial);
    this.halo.name = "glow";
    this.halo.position.y = CENTER_Y - 0.02;
    this.halo.renderOrder = 6;
    inner.add(this.lantern, this.tears, eyeFrame, tip, front, this.halo);
    this.body.add(inner);
    this.pivot.add(this.body);
    this.stem.tip.add(this.pivot);

    this.content.add(this.soil, this.foliage, this.stem.mesh);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  lookAt(direction: Vector3): void {
    this.eyes.lookAt(_look.copy(direction).applyQuaternion(_toEyes));
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownFoliage();
    // One tear in the paper per fifth of health lost.
    const tears = Math.min(this.tearEnds.length, Math.floor((1 - this.health) * 5 + 1e-6));
    this.tears.visible = tears > 0;
    this.tears.geometry.setDrawRange(0, tears > 0 ? this.tearEnds[tears - 1]! : 0);
  }

  protected override onPoke(): void {
    this.eyes.blink();
    this.lookAt(LOOKS[0]!);
    this.nextLook = 1.8;
    this.swingZ.impulse(Math.random() < 0.5 ? -1.4 : 1.4);
    this.swingX.impulse(0.8);
    this.hello = 1;
  }

  protected override onAlert(): void {
    // Eek: a startled double blink, and a little jump on the stalk.
    this.eyes.blink(true);
    this.swingZ.impulse(-1.2);
  }

  protected override onHurt(): void {
    this.ownFoliage();
    this.hurtFlash = 1;
    this.eyes.blink();
    // Knocked back on its stalk, away from the biter.
    this.swingZ.impulse(-2.6);
    this.swingX.impulse((Math.random() - 0.5) * 1.6);
  }

  protected override onDie(): void {
    this.ownFoliage();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
    this.swingZ.impulse(-1.5);
  }

  protected override onProduce(): void {
    this.setMood("happy", 1.5);
    this.swingX.impulse(1.1);
    this.swingZ.impulse(0.9);
  }

  protected override onSettle(): void {
    this.swingX.value = this.swingX.velocity = 0;
    this.swingZ.value = this.swingZ.velocity = 0;
    this.eyes.settle();
  }

  private ownFoliage(): void {
    if (this.foliageOwn) return;
    this.foliageOwn = MATERIALS.foliage();
    this.foliage.material = this.foliageOwn;
  }

  protected pose(f: PlantFrame): void {
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;
    const d = f.death;
    const r = f.release;
    const k = f.energy;

    // Defeat: a shocked flinch, the light gutters out, the lantern crumples and sinks.
    const shock = d > 0 ? 1 - window01(d, 0.08, 0.2) : 0;
    const collapse = easeInOutSine(window01(d, 0.18, 0.5));
    const sink = Math.pow(window01(d, 0.62, 0.38), 2);
    const wilt = Math.max(f.wilt, collapse);

    // Planting: soil heaps up, leaves unfurl, the stem springs up, the lantern pops on.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const leafT = growing ? easeOutBack(window01(g, 0.1, 0.5), 2.4) : 1;
    const stemT = growing ? easeOutBack(window01(g, 0.24, 0.45), 1.8) : 1;
    const lanternT = growing ? easeOutElastic(window01(g, 0.5, 0.7), 0.9) : 1;
    if (growing && g > 1.05 && g - f.dt <= 1.05) this.hello = 1; // first light: a little "hello" glow
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));
    const leafFlat = 1 - 0.4 * f.wilt - 0.5 * collapse;
    this.foliage.scale.set(Math.max(1e-3, leafT * (1 + 0.08 * wilt)), Math.max(1e-3, leafT * leafFlat), Math.max(1e-3, leafT * (1 + 0.08 * wilt)));
    this.foliage.rotation.y = (1 - leafT) * -0.9 + Math.sin(t * 31) * f.flinch * 0.12;
    const stemS = Math.max(1e-3, stemT);
    this.stem.bones[0]!.scale.set(stemS, stemS * (1 - 0.1 * f.wilt), stemS);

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

    // A little hum now and then: it rocks on its stalk with its eyes happily shut.
    const threat = this.threat;
    if (m > 0 && d === 0 && !growing && !threat && r < 0 && k === 0 && f.wilt < 0.5) {
      this.nextHum -= f.dt;
      if (this.nextHum <= 0 && this.humTime < 0) {
        this.humTime = 0;
        this.nextHum = 8 + Math.random() * 8;
        this.setMood("happy", 2.2);
      }
    }
    let hum = 0;
    if (this.humTime >= 0) {
      this.humTime += f.dt;
      hum = Math.sin(Math.PI * Math.min(1, this.humTime / 2.4));
      if (this.humTime >= 2.4 || threat || d > 0) this.humTime = -1;
    }

    // Release: squash, then the lobes burst open, hold, and close again.
    const releasing = r >= 0;
    const squashR = releasing ? Math.sin(Math.PI * window01(r, 0, 0.22)) * (1 - window01(r, 0.1, 0.12)) : 0;
    const open = releasing ? easeOutBack(window01(r, 0.12, 0.2), 1.6) * (1 - easeInOutSine(window01(r, 0.72, 0.55))) : 0;
    const mouthO = releasing ? window01(r, 0.08, 0.14) * (1 - window01(r, 0.75, 0.35)) : 0;
    const flash = releasing ? Math.exp(-(((r - 0.32) / 0.3) ** 2)) : 0;

    // Stem: idle sway, poke wobble, a nervous lean when a zombie is near, wilting and the final flop.
    const sway = (phase: number, amp: number) => Math.sin(t * 1.05 - phase) * amp * m;
    const scared = threat ? 1 : 0;
    const tremble = scared * Math.sin(t * 34) * 0.012;
    const charge = k * k;
    const shiver = smoothstep(0.7, 1, k) * Math.sin(t * 41) * 0.02;
    const bones = this.stem.bones;
    const b1 = sway(0, 0.03) + f.wobble * 0.1 + f.flinch * 0.1 + 0.05 * scared - 0.04 * f.wilt + 0.25 * collapse + tremble;
    const b2 = sway(0.6, 0.04) + f.wobble * 0.14 + f.flinch * 0.12 + 0.06 * scared - 0.07 * f.wilt + 0.35 * collapse + shiver;
    const b3 = sway(1.2, 0.05) + f.wobble * 0.18 + f.flinch * 0.14 + 0.05 * scared - 0.12 * f.wilt - 0.25 * charge * 0.2 + 0.5 * collapse - shiver;
    bones[1]!.rotation.z = b1;
    bones[2]!.rotation.z = b2;
    bones[3]!.rotation.z = b3;
    const x1 = Math.sin(t * 0.8) * 0.03 * m + f.wobble * 0.06 + 0.1 * collapse;
    const x2 = Math.sin(t * 0.8 - 0.7) * 0.035 * m;
    const x3 = Math.sin(t * 0.8 - 1.4) * 0.04 * m - f.wobble * 0.08 - 0.08 * collapse;
    bones[1]!.rotation.x = x1;
    bones[2]!.rotation.x = x2;
    bones[3]!.rotation.x = x3;

    // The lantern hangs like a pendulum: it mostly cancels the stem's bend, then swings on springs.
    const swingTargetZ = Math.sin(t * 1.3 + 0.4) * 0.05 * m + hum * Math.sin(t * 4.2) * 0.16 - 0.12 * scared + (k > 0 ? 0.05 * charge : 0);
    const swingTargetX = Math.sin(t * 0.9) * 0.04 * m + hum * Math.sin(t * 2.1) * 0.06;
    const sz = f.dt > 0 ? this.swingZ.update(f.dt, swingTargetZ) : this.swingZ.value;
    const sx = f.dt > 0 ? this.swingX.update(f.dt, swingTargetX) : this.swingX.value;
    const lift = FACE_TILT * (1 - collapse);
    this.pivot.rotation.z = -0.88 * (b1 + b2 + b3) + sz + tremble * 2 + shiver * 1.5 - 0.55 * collapse + lift * Math.cos(FACE_THETA);
    this.pivot.rotation.x = -0.88 * (x1 + x2 + x3) + sx - lift * Math.sin(FACE_THETA);
    this.pivot.scale.setScalar(Math.max(1e-3, lanternT));

    // Lantern body: breathing, swelling with energy, the release squash, crumpling on defeat.
    const breath = Math.sin(t * (1.7 - 0.5 * f.wilt)) * m * (1 - 0.5 * f.wilt);
    const swell = 0.07 * charge;
    const squash = f.squash * 0.06 + 0.14 * squashR;
    const crumple = 1 - 0.42 * collapse;
    const wobble = Math.sin(t * 23) * 0.05 * collapse * (1 - sink);
    this.body.scale.set(
      crumple * (1 + 0.02 * breath + swell + squash * 0.7 + wobble),
      crumple * (1 - 0.015 * breath + swell * 0.6 - squash + 0.06 * open),
      crumple * (1 + 0.02 * breath + swell + squash * 0.7 - wobble),
    );
    this.body.rotation.y = Math.sin(t * 0.6) * 0.05 * m + f.flinch * 0.2 + (d > 0 ? Math.sin(t * 50) * 0.08 * shock : 0);
    const influences = this.lantern.morphTargetInfluences!;
    influences[0] = open;
    influences[1] = Math.max(mouthO, 0.65 * scared, d > 0 ? 0.8 * shock : 0);

    // Sinking away at the end of the defeat animation.
    this.content.position.y = -0.55 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.65 * sink));

    // Glow: a slow breath at rest, building with energy, a flash on release, flickers when hurt or scared.
    this.hurtFlash = Math.max(0, this.hurtFlash - f.dt * 3);
    this.hello = Math.max(0, this.hello - f.dt * 1.6);
    const idle = 0.16 + 0.05 * Math.sin(t * 1.3) * m + 0.08 * hum;
    let glow = idle + 1.35 * Math.pow(k, 1.6) + 1.1 * flash + 0.7 * this.hello * this.hello;
    if (scared) glow *= 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 7.3);
    if (this.hurtFlash > 0) glow *= 1 - 0.65 * this.hurtFlash * (Math.sin(t * 70) > 0 ? 1 : 0.35);
    glow *= (1 - 0.55 * f.wilt) * clamp01(lanternT);
    if (d > 0) {
      // The light gutters out: three flickers, then dark.
      const gutter = d < 0.32 ? (Math.sin(d * 95) > -0.2 ? 1 - d / 0.4 : 0.15) : 0;
      glow = (idle + 0.6) * gutter;
    }
    this.glow = glow;
    // Lit from inside, the paper's own (reflected) colour gives way to the light shining through it.
    const lit = smoothstep(0.25, 1.6, glow);
    _paperTint.copy(WHITE).lerp(WILT_PAPER, wilt * 0.85);
    this.paper.color.copy(_paperTint);
    this.paper.glowUniforms.dim.value = 0.5 * lit;
    this.paper.emissiveIntensity = 0.55 * Math.min(glow, 2.4);
    this.stemMaterial.color.copy(_paperTint);
    this.stemMaterial.emissiveIntensity = 0.3 * Math.min(glow, 2) + 0.12;
    this.lidMaterial.color.copy(_paperTint).multiplyScalar(1 - 0.4 * lit);
    this.lidMaterial.emissive.copy(LID_GLOW).multiplyScalar(0.3 * Math.min(glow, 2.2));
    this.haloMaterial.opacity = Math.min(0.6, 0.04 + 0.28 * glow) * clamp01(lanternT) * (1 - sink);
    this.halo.scale.setScalar(0.95 + 0.3 * Math.min(1.5, glow) + 0.15 * flash);
    if (this.foliageOwn) {
      this.foliageOwn.color.copy(WHITE).lerp(WILT_FOLIAGE, wilt);
      this.foliageOwn.emissive.copy(WILT_GLOW).multiplyScalar(wilt * 1.6);
    }

    // Eyes: mood sets the lids; wide with energy and fright; happy when it gives its light away.
    const tired = 1 - 0.35 * f.wilt;
    const deathLids = d > 0 ? (1 - collapse) * (1 + shock * 0.15) : 1;
    let openness = MOOD_OPENNESS[f.mood] * (f.mood === "surprised" || f.mood === "focused" ? 1 : tired);
    if (k > 0.45 && f.mood !== "hurt") openness = Math.max(openness, 0.9 + 0.1 * smoothstep(0.45, 0.9, k));
    if (releasing && r < 0.34) openness = 1;
    if (hum > 0 && !releasing) openness = Math.min(openness, 0.12 + 0.2 * (1 - hum));
    this.eyes.baseOpenness = awake ? Math.min(1, openness * deathLids) : 0;
    if (awake && threat && d === 0) {
      this.lookAt(_look.copy(threat).sub(HEAD));
      this.nextLook = 0.8;
    } else if (awake && k > 0.35 && d === 0) {
      this.lookAt(LOOKS[2]!); // glancing up at its own brightening light
      this.nextLook = 1;
    } else if (awake && m > 0 && d === 0) {
      this.nextLook -= f.dt;
      if (this.nextLook <= 0) {
        const look = LOOKS[Math.floor(Math.random() * LOOKS.length)]!;
        this.lookAt(_look.copy(look).add(new Vector3(0, -0.7 * f.wilt, 0)));
        this.nextLook = 2 + Math.random() * 3.5;
      }
    }
    this.eyes.update(f.dt, Math.max(m, threat ? 1 : 0));
  }

  dispose(): void {
    this.root.removeFromParent();
    this.stem.mesh.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.tears.geometry.dispose();
    this.paper.dispose();
    this.stemMaterial.dispose();
    this.lidMaterial.dispose();
    this.haloMaterial.dispose();
    this.foliageOwn?.dispose();
  }
}

export const LANTERN_BLOOM: PlantSpecies = {
  id: "lantern-bloom",
  name: "Lantern Bloom",
  blurb: "A shy Chinese lantern plant that glows brighter and brighter, then pops out a Bloom bud of energy.",
  createModel: () => new LanternBloomModel(),
  fieldScale: 1.3,
  combat: {
    maxHealth: 100,
    // Bites land on the hanging lantern's front.
    front: 0.72,
  },
  seed: { cost: 50, cooldown: 7 },
  production: { amount: 25, interval: 12, charge: 3 },
  hitVolumes: [new Box3(new Vector3(-0.62, 0, -0.45), new Vector3(0.66, 1.45, 0.48))],
  portrait: {
    camera: new Vector3(1.4, 1.55, 3.4),
    target: new Vector3(-0.02, 0.78, 0),
    fov: 30,
  },
};
