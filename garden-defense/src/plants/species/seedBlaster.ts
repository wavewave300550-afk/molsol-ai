import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  type Material,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { blobGeometry, paintGradient, rockGeometry } from "../../geometry/organic.ts";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { cartoon } from "../../render/materials.ts";
import { easeInOutSine, easeOutBack, easeOutElastic, window01 } from "../../utils/easing.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { Random } from "../../utils/random.ts";
import { blossomGeometry, budGeometry } from "../parts/blossom.ts";
import { CartoonEyes } from "../parts/CartoonEyes.ts";
import { FlexStem } from "../parts/FlexStem.ts";
import { leafGeometry } from "../parts/leaf.ts";
import { type PlantFrame, PlantModelBase } from "../PlantModelBase.ts";
import type { PlantMood, PlantSpecies } from "../types.ts";

/**
 * SEED BLASTER: a squirting-cucumber (Ecballium elaterium) character.
 *
 * A plump, ribbed, bristly fruit with a puckered nozzle sits on a hairy,
 * springy stem and glares down its lane, blasting seeds at intruders: it
 * swells, spits with a springy recoil, and settles back. Heart-shaped, wavy
 * grey-green leaves and small yellow flowers grow from a fresh soil mound.
 *
 * Damage is never shown as numbers: bitten patches appear on the fruit, the
 * leaves flatten and yellow, the stem sags and the eyes grow tired. Defeat is
 * a cartoon deflate-and-flop into the soil.
 */

const C = {
  skinTop: 0x84cd56,
  skinBottom: 0x3b8a35,
  skinStripe: 0xbfe691,
  skinEnd: 0x3d7f35,
  bristle: 0xeaf8d2,
  blush: 0xff9ab0,
  lip: 0xd2ec84,
  lipDark: 0x93c456,
  mouth: 0x22301d,
  seed: 0x5c3a21,
  calyx: 0x3a8a39,
  calyxTip: 0x78c656,
  brow: 0x2b5c2d,
  lid: 0x8fd35e,
  lash: 0x2b5f2c,
  stemBase: 0x347c35,
  stemTip: 0x62b247,
  stemStripe: 0x8fcd6c,
  hair: 0xe6f6c9,
  leaf: { base: 0x3e9042, light: 0x6cb955, vein: 0xa9da7e, rim: 0x245f30, petiole: 0x55a046 },
  petal: 0xffd23c,
  petalTip: 0xfff3a6,
  heart: 0xf0971d,
  sepal: 0x4f9a3f,
  bud: 0xd7e56a,
  soilDark: 0x553621,
  soilLight: 0x93633f,
  crumb: 0x6f4a2f,
  flesh: 0xf1f9d2,
  fleshRim: 0xb6db7c,
} as const;

/**
 * How the plant's colours turn as it is damaged. Toon materials multiply the
 * vertex colours (which can only darken), so a warm glow is added on top to
 * shift greens towards straw yellow instead of just making them murky.
 */
const WILT_TINT = { fruit: new Color(0xf2e6b0), foliage: new Color(0xf0c873), stem: new Color(0xe6d28e) } as const;
const WILT_GLOW = { fruit: new Color(0x2a2408), foliage: new Color(0x3a2a04), stem: new Color(0x2c2408) } as const;
const WHITE = new Color(0xffffff);
const _flash = new Color();

const FRUIT_LENGTH = 1.0;
const FRUIT_RADIUS = 0.3;
const EYE_S = 0.6;
const EYE_THETA = 0.6;
const EYE_RADIUS = 0.12;
const FACE_ANGLE = 0.95;
const FRUIT_PITCH = 0.26;
const FRUIT_YAW = -0.08;
const GROW_SECONDS = 1.25;

// --- Fruit surface -------------------------------------------------------------

function profile(s: number): { r: number; y: number } {
  const sinTerm = Math.max(0, Math.sin(Math.PI * s * 0.955));
  const exponent = s < 0.55 ? 0.5 : 0.5 + (s - 0.55) * 0.85;
  const r = FRUIT_RADIUS * Math.pow(sinTerm, exponent) * (1 + 0.08 * (0.5 - s));
  return { r, y: 0.05 * FRUIT_LENGTH * Math.sin(Math.PI * s) };
}

/** A point on the ribbed fruit surface (s along the fruit, θ around it, 0 = top). */
function surface(s: number, theta: number, bumps = true, target = new Vector3()): Vector3 {
  const { r, y } = profile(s);
  const rib = 1 + 0.028 * Math.cos(8 * theta) * Math.sqrt(Math.max(0, Math.sin(Math.PI * s)));
  const bump = bumps ? 1 + (valueNoise3(s * 7, Math.cos(theta) * 2.2, Math.sin(theta) * 2.2, 5) - 0.5) * 0.04 : 1;
  const rr = r * rib * bump;
  return target.set(s * FRUIT_LENGTH, y + rr * Math.cos(theta) * 0.97, rr * Math.sin(theta));
}

function surfaceNormal(s: number, theta: number): Vector3 {
  const e = 0.004;
  const ds = surface(Math.min(1, s + e), theta, false).sub(surface(Math.max(0, s - e), theta, false));
  const dt = surface(s, theta + e, false).sub(surface(s, theta - e, false));
  return new Vector3().crossVectors(ds, dt).normalize();
}

function fruitBodyGeometry(): BufferGeometry {
  const ns = 28;
  const nt = 34;
  const rows = ns + 1;
  const positions = new Float32Array(rows * nt * 3);
  const colors = new Float32Array(rows * nt * 3);
  const p = new Vector3();
  const c = new Color();
  const bottom = new Color(C.skinBottom);
  const top = new Color(C.skinTop);
  const stripe = new Color(C.skinStripe);
  const end = new Color(C.skinEnd);
  const lip = new Color(C.lip);
  const blush = new Color(C.blush);
  for (let i = 0; i < rows; i++) {
    const s = i / ns;
    for (let j = 0; j < nt; j++) {
      const theta = (j / nt) * Math.PI * 2;
      surface(s, theta, true, p);
      const k = (i * nt + j) * 3;
      positions.set([p.x, p.y, p.z], k);
      const up = (Math.cos(theta) + 1) / 2;
      c.copy(bottom).lerp(top, smoothstep(0.08, 0.95, up));
      c.lerp(stripe, smoothstep(0.55, 0.95, Math.cos(8 * theta)) * Math.sqrt(Math.max(0, Math.sin(Math.PI * s))) * 0.34);
      c.lerp(end, (1 - smoothstep(0, 0.14, s)) * 0.6);
      c.lerp(lip, smoothstep(0.88, 1, s) * 0.45);
      // Rosy cheeks on both sides, below and ahead of the eyes.
      for (const side of [-1, 1]) {
        let dTheta = theta - side * 1.3;
        dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
        const w = Math.exp(-((s - 0.73) ** 2 / 0.004 + dTheta ** 2 / 0.09));
        c.lerp(blush, w * 0.6);
      }
      colors.set([c.r, c.g, c.b], k);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nt; j++) {
      const a = i * nt + j;
      const b = i * nt + ((j + 1) % nt);
      const d = a + nt;
      const e = b + nt;
      index.push(a, d, b, b, d, e);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(positions, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Up-axis aligned to `dir`, positioned at `at`. */
function orient(dir: Vector3, at: Vector3, scale = new Vector3(1, 1, 1)): Matrix4 {
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
  return new Matrix4().compose(at, q, scale);
}

function eyeCenters(): Vector3[] {
  return [-1, 1].map((side) => {
    const s = surface(EYE_S, side * EYE_THETA, false);
    const n = new Vector3(0, Math.cos(EYE_THETA), side * Math.sin(EYE_THETA));
    return s.addScaledVector(n, -EYE_RADIUS * 0.35);
  });
}

interface SharedAssets {
  fruit: BufferGeometry;
  bites: { geometry: BufferGeometry; ends: number[] };
  soil: BufferGeometry;
  foliage: BufferGeometry[];
  eyes: CartoonEyes; // template: geometries are shared by every instance
  materials: {
    fruit: MeshToonMaterial;
    foliage: MeshToonMaterial;
    stem: MeshToonMaterial;
    soil: MeshToonMaterial;
  };
}

let shared: SharedAssets | null = null;

function buildFruitGeometry(scleras: BufferGeometry): BufferGeometry {
  const rng = new Random(404);
  const b = new PartBuilder();
  b.add(fruitBodyGeometry());
  b.add(scleras);

  // Determined little brows behind the eyes.
  for (const side of [-1, 1]) {
    const theta = side * 0.52;
    const at = surface(0.47, theta, false);
    const n = surfaceNormal(0.47, theta);
    const across = new Vector3(0, -Math.sin(theta), Math.cos(theta));
    const basis = new Matrix4().makeBasis(new Vector3(1, 0, 0), n, across);
    const tilt = new Matrix4().makeRotationY(side * -0.38);
    const brow = new SphereGeometry(1, 12, 8);
    brow.scale(0.032, 0.022, 0.085);
    b.add(brow, { matrix: new Matrix4().setPosition(at.addScaledVector(n, 0.012)).multiply(basis).multiply(tilt), color: C.brow });
  }

  // Puckered nozzle with a dark opening and a few seeds peeking out.
  const front = profile(1);
  const tip = new Vector3(FRUIT_LENGTH, front.y, 0);
  const lip = new TorusGeometry(front.r + 0.014, 0.032, 9, 22);
  lip.rotateY(Math.PI / 2);
  const lipPos = lip.attributes.position!;
  const lipCol = new Float32Array(lipPos.count * 3);
  const lc = new Color();
  for (let i = 0; i < lipPos.count; i++) {
    lc.set(C.lipDark).lerp(new Color(C.lip), (lipPos.getY(i) / (front.r + 0.05) + 1) / 2);
    lipCol.set([lc.r, lc.g, lc.b], i * 3);
  }
  lip.setAttribute("color", new BufferAttribute(lipCol, 3));
  b.add(lip, { matrix: new Matrix4().makeTranslation(tip.x - 0.006, tip.y, tip.z) });
  const mouth = new CircleGeometry(front.r + 0.008, 20);
  mouth.rotateY(Math.PI / 2);
  b.add(mouth, { matrix: new Matrix4().makeTranslation(tip.x - 0.018, tip.y, tip.z), color: C.mouth });
  for (const [dy, dz] of [
    [0.018, -0.012],
    [-0.014, 0.018],
    [-0.012, -0.02],
  ] as const) {
    const seed = new SphereGeometry(0.019, 8, 6);
    seed.scale(0.7, 1.5, 1);
    b.add(seed, { matrix: new Matrix4().makeTranslation(tip.x - 0.01, tip.y + dy, tip.z + dz), color: C.seed });
  }

  // Star-shaped calyx where the stem holds the fruit, plus the short stalk.
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3;
    const radial = new Vector3(0, Math.cos(a), Math.sin(a));
    const sepal = paintGradient(new ConeGeometry(0.06, 0.2, 6), C.calyx, C.calyxTip);
    const dir = new Vector3(0.62, 0, 0).add(radial).normalize();
    b.add(sepal, { matrix: orient(dir, new Vector3(0.05, 0, 0).addScaledVector(radial, 0.075), new Vector3(1, 1, 0.38)) });
  }
  const stalk = new CylinderGeometry(0.05, 0.065, 0.16, 12);
  stalk.rotateZ(Math.PI / 2);
  b.add(stalk, { matrix: new Matrix4().makeTranslation(-0.03, 0, 0), color: C.stemTip });

  // Bristles: fine pale hairs, swept back like the real fruit's soft prickles.
  const hair = new ConeGeometry(0.0055, 0.05, 4);
  hair.translate(0, 0.025, 0);
  let placed = 0;
  for (let attempt = 0; attempt < 400 && placed < 64; attempt++) {
    const s = rng.range(0.1, 0.92);
    const theta = rng.range(-Math.PI, Math.PI);
    const nearEye = [-1, 1].some((side) => Math.abs(s - EYE_S) < 0.15 && Math.abs(theta - side * EYE_THETA) < 0.55);
    const nearBrow = Math.abs(s - 0.47) < 0.08 && Math.abs(Math.abs(theta) - 0.52) < 0.3;
    if (nearEye || nearBrow) continue;
    const at = surface(s, theta, false);
    const n = surfaceNormal(s, theta);
    const swept = n.clone().addScaledVector(new Vector3(-1, 0, 0), 0.7).normalize();
    b.add(hair, { matrix: orient(swept, at.clone().addScaledVector(n, -0.004), new Vector3(1, rng.range(0.7, 1.15), 1)), color: C.bristle });
    placed++;
  }
  return b.build();
}

/** Where bites show up on the fruit, in the order they appear (front first, facing the camera). */
const BITES = [
  { s: 0.86, theta: 1.2, size: 1 },
  { s: 0.93, theta: 0.12, size: 0.9 },
  { s: 0.73, theta: 1.95, size: 0.95 },
  { s: 0.88, theta: -1.05, size: 0.9 },
] as const;

/**
 * Bitten patches: pale flesh with scalloped tooth-mark edges and a couple of
 * seeds, moulded onto the fruit's surface. All four live in one geometry, in
 * order, so a plant reveals them one by one with its draw range.
 * Returns the geometry and the index count after each bite.
 */
function buildBiteGeometry(): { geometry: BufferGeometry; ends: number[] } {
  const b = new PartBuilder();
  const ends: number[] = [];
  let total = 0;
  const flesh = new Color(C.flesh);
  const rim = new Color(C.fleshRim);
  BITES.forEach((bite, k) => {
    const disc = new RingGeometry(0.001, 1, 28, 4);
    const pos = disc.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    const c = new Color();
    const across = profile(bite.s).r;
    for (let i = 0; i < pos.count; i++) {
      const u0 = pos.getX(i);
      const v0 = pos.getY(i);
      const rho = Math.hypot(u0, v0);
      const phi = Math.atan2(v0, u0);
      // Scalloped edge: the marks of a row of blunt teeth.
      const edge = 1 + 0.16 * Math.pow(Math.abs(Math.cos(phi * 3.5 + k)), 2) - 0.08;
      const u = u0 * edge;
      const v = v0 * edge;
      const sAt = bite.s + (u * 0.085 * bite.size) / FRUIT_LENGTH;
      const thetaAt = bite.theta + (v * 0.075 * bite.size) / across;
      const p = surface(sAt, thetaAt, true);
      const n = surfaceNormal(sAt, thetaAt);
      // A shallow dent: the centre sits a hair below the rim.
      p.addScaledVector(n, 0.009 - 0.006 * (1 - rho * rho));
      pos.setXYZ(i, p.x, p.y, p.z);
      c.copy(flesh).lerp(rim, smoothstep(0.55, 1, rho));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    disc.setAttribute("color", new BufferAttribute(colors, 3));
    disc.computeVertexNormals();
    const part = new PartBuilder();
    part.add(disc);
    for (const [du, dv] of [
      [-0.25, 0.2],
      [0.3, -0.15],
    ] as const) {
      const sAt = bite.s + (du * 0.085 * bite.size) / FRUIT_LENGTH;
      const thetaAt = bite.theta + (dv * 0.075 * bite.size) / across;
      const at = surface(sAt, thetaAt, true);
      const n = surfaceNormal(sAt, thetaAt);
      const seed = new SphereGeometry(0.014, 8, 6);
      seed.scale(1.6, 0.6, 1);
      part.add(seed, { matrix: orient(n, at.addScaledVector(n, 0.006)).multiply(new Matrix4().makeRotationY(k + du * 3)), color: C.seed });
    }
    const geometry = part.build();
    total += geometry.index!.count;
    ends.push(total);
    b.add(geometry);
  });
  return { geometry: b.build(), ends };
}

function buildSoilGeometry(): BufferGeometry {
  const rng = new Random(77);
  const b = new PartBuilder();
  const mound = paintGradient(blobGeometry({ detail: 2, seed: 33, roughness: 0.22, flatBottom: 0.85 }), C.soilDark, C.soilLight, {
    speckle: 0.1,
    seed: 3,
  });
  b.add(mound, { matrix: new Matrix4().compose(new Vector3(0, 0.035, 0), new Quaternion(), new Vector3(0.5, 0.095, 0.5)) });
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0.32, 0.56);
    const k = rng.range(0.035, 0.06);
    b.add(rockGeometry(rng.int(1, 6)), {
      matrix: new Matrix4().compose(
        new Vector3(Math.cos(a) * d, 0.03, Math.sin(a) * d),
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rng.range(0, 6)),
        new Vector3(k, k * 0.7, k),
      ),
      color: i % 3 === 0 ? C.soilLight : C.crumb,
    });
  }
  return b.build();
}

function buildFoliageGeometry(variant: number): BufferGeometry {
  const rng = new Random(900 + variant * 17);
  const b = new PartBuilder({ sway: true });
  // Big heart-shaped, wavy leaves around the base. The front (+X, the lane)
  // is left open so the fruit has a clear line of sight.
  const leaves = [
    { az: Math.PI, len: 0.72, wid: 0.6 },
    { az: 2.15, len: 0.66, wid: 0.55 },
    { az: -2.2, len: 0.7, wid: 0.57 },
    { az: 0.95, len: 0.54, wid: 0.46 },
    { az: -1.0, len: 0.57, wid: 0.48 },
  ];
  leaves.forEach((l, i) => {
    const geometry = leafGeometry({
      length: l.len * rng.range(0.94, 1.06),
      width: l.wid * rng.range(0.94, 1.06),
      petiole: 0.1,
      lobe: 0.24,
      waves: 5,
      waveDepth: 0.055,
      arch: 0.16,
      droop: 0.27,
      cup: 0.2,
      ruffle: 0.028,
      seed: variant * 7 + i,
      colors: C.leaf,
    });
    const az = l.az + rng.range(-0.12, 0.12);
    const m = new Matrix4()
      .makeRotationY(az)
      .multiply(new Matrix4().makeTranslation(0.06, 0.09, 0))
      .multiply(new Matrix4().makeRotationZ(rng.range(0.24, 0.36)))
      .multiply(new Matrix4().makeRotationX(rng.range(-0.15, 0.15)));
    b.add(geometry, { matrix: m, sway: 0.07 });
  });

  // Small yellow flowers on short stalks, and a bud.
  const flowers = [
    { x: -0.3, z: 0.3, len: 0.36, bend: -0.08, r: 0.1 },
    { x: 0.2, z: -0.34, len: 0.3, bend: 0.06, r: 0.09 },
  ];
  for (const f of flowers) {
    const g = blossomGeometry({
      radius: f.r,
      petal: C.petal,
      petalTip: C.petalTip,
      heart: C.heart,
      sepal: C.sepal,
      open: 0.85,
      stalk: { length: f.len, bend: f.bend, color: C.stemTip },
    });
    const m = new Matrix4().makeTranslation(f.x, 0.04, f.z).multiply(new Matrix4().makeRotationY(Math.atan2(f.z, f.x)));
    b.add(g, { matrix: m, sway: 0.06 });
  }
  const bud = budGeometry({ size: 0.07, color: C.bud, sepal: C.sepal, stalk: 0.26, bend: -0.05, stalkColor: C.stemTip });
  b.add(bud, { matrix: new Matrix4().makeTranslation(-0.08, 0.04, -0.3), sway: 0.06 });
  return b.build();
}

/** Material recipes; a damaged plant makes its own copies so it can wilt alone. */
const MATERIALS = {
  fruit: () => cartoon({ vertexColors: true, rim: 0.38 }),
  foliage: () => cartoon({ vertexColors: true, wind: "attribute", doubleSided: true, rim: 0.22 }),
  stem: () => cartoon({ vertexColors: true, doubleSided: true, rim: 0.3 }),
  soil: () => cartoon({ vertexColors: true, rim: 0.1 }),
};

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = {
    fruit: MATERIALS.fruit(),
    foliage: MATERIALS.foliage(),
    stem: MATERIALS.stem(),
    soil: MATERIALS.soil(),
  };
  const eyes = new CartoonEyes(
    { centers: eyeCenters(), radius: EYE_RADIUS, faceAngle: FACE_ANGLE, lid: C.lid, lash: C.lash },
    materials.fruit,
  );
  shared = {
    fruit: buildFruitGeometry(eyes.scleraGeometry),
    bites: buildBiteGeometry(),
    soil: buildSoilGeometry(),
    foliage: [0, 1, 2].map(buildFoliageGeometry),
    eyes,
    materials,
  };
  return shared;
}

// --- Stem ----------------------------------------------------------------------

const STEM_POINTS = [
  new Vector3(-0.1, 0.02, 0),
  new Vector3(-0.27, 0.36, 0.02),
  new Vector3(-0.22, 0.72, 0),
  new Vector3(-0.07, 0.95, 0),
  new Vector3(0.07, 1.03, 0),
];

const stemRadius = (t: number) =>
  (0.085 + (0.058 - 0.085) * t) * (1 + 0.14 * Math.exp(-(((t - 0.36) / 0.045) ** 2)) + 0.12 * Math.exp(-(((t - 0.7) / 0.045) ** 2)));

function createStem(material: MeshToonMaterial): FlexStem {
  return new FlexStem({
    cacheKey: "seed-blaster",
    points: STEM_POINTS,
    radius: stemRadius,
    colors: { base: C.stemBase, tip: C.stemTip, stripe: C.stemStripe },
    material,
    decorate: ({ builder, frameAt, skin }) => {
      const rng = new Random(55);
      // Fine hairs along the stem.
      const hair = new ConeGeometry(0.008, 0.055, 4);
      hair.translate(0, 0.0275, 0);
      for (let i = 0; i < 26; i++) {
        const t = rng.range(0.08, 0.92);
        const f = frameAt(t);
        const a = rng.range(0, Math.PI * 2);
        const out = f.normal.clone().multiplyScalar(Math.cos(a)).addScaledVector(f.binormal, Math.sin(a));
        const dir = out.clone().addScaledVector(f.tangent, 0.7).normalize();
        builder.add(skin(t, hair.clone()), { matrix: orient(dir, f.point.clone().addScaledVector(out, f.radius * 0.9)), color: C.hair });
      }
      // A leaf partway up, reaching back towards the viewer.
      const leafT = 0.47;
      const lf = frameAt(leafT);
      const leaf = leafGeometry({
        length: 0.42,
        width: 0.34,
        petiole: 0.06,
        lobe: 0.22,
        waves: 4,
        waveDepth: 0.06,
        arch: 0.14,
        droop: 0.3,
        cup: 0.22,
        ruffle: 0.03,
        seed: 12,
        colors: C.leaf,
      });
      const dirX = new Vector3(-0.55, 0.32, 0.77).normalize();
      const up = new Vector3(0, 1, 0).addScaledVector(dirX, -dirX.y).normalize();
      const basis = new Matrix4().makeBasis(dirX, up, new Vector3().crossVectors(dirX, up));
      basis.setPosition(lf.point.clone().addScaledVector(dirX, lf.radius * 0.6));
      builder.add(skin(leafT, leaf), { matrix: basis });
      // A flower near the top, just behind the fruit.
      const ft = 0.84;
      const ff = frameAt(ft);
      const flower = blossomGeometry({
        radius: 0.085,
        petal: C.petal,
        petalTip: C.petalTip,
        heart: C.heart,
        sepal: C.sepal,
        open: 0.8,
        stalk: { length: 0.13, bend: -0.05, color: C.stemTip },
      });
      const fm = new Matrix4()
        .makeTranslation(ff.point.x - 0.03, ff.point.y, ff.point.z + ff.radius * 0.6)
        .multiply(new Matrix4().makeRotationX(0.55))
        .multiply(new Matrix4().makeRotationZ(0.35));
      builder.add(skin(ft, flower), { matrix: fm });
    },
  });
}

// --- Model ---------------------------------------------------------------------

const LOOKS: readonly Vector3[] = [
  new Vector3(1, 0.12, 0), // watch the lane
  new Vector3(1, 0.12, 0),
  new Vector3(0.2, 0.75, 0.65), // glance at the player
  new Vector3(0.45, 1, 0.1), // look up
  new Vector3(0.8, 0.3, -0.45), // peek along the row
];

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.86, happy: 0.5, focused: 0.62, surprised: 1, hurt: 0.12 };
/** Roughly where the eyes are in model space, for aiming the gaze at a threat. */
const HEAD = new Vector3(0.5, 1.12, 0);
const _look = new Vector3();

export class SeedBlasterModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly foliage: Mesh;
  private readonly stem: FlexStem;
  private readonly fruitPivot = new Group();
  private readonly fruitBody = new Group();
  private readonly eyes: CartoonEyes;
  private readonly bites: Mesh;
  private readonly biteEnds: readonly number[];
  private readonly toFruit: Quaternion;
  private nextLook = 1.5;
  private eyesAwake = true;
  private hurtFlash = 0;
  /** Per-plant material copies, made the first time this plant is hurt. */
  private own: { fruit: MeshToonMaterial; foliage: MeshToonMaterial; stem: MeshToonMaterial } | null = null;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
    this.attackWindup = 0.2;
    this.deathDuration = 1.4;
    const a = assets();
    this.root.name = "seed-blaster";

    this.soil = new Mesh(a.soil, a.materials.soil);
    this.soil.name = "soil";
    this.soil.receiveShadow = true;

    this.foliage = new Mesh(a.foliage[variant % a.foliage.length]!, a.materials.foliage);
    this.foliage.name = "foliage";
    // Leaves lie low on the tile; the soil mound grounds them, so skip the
    // shadow pass for them (a full lawn saves ~45 draws per shadow refresh).
    this.foliage.castShadow = false;
    this.foliage.receiveShadow = true;

    this.stem = createStem(a.materials.stem);
    this.stem.mesh.castShadow = true;
    this.stem.mesh.receiveShadow = true;

    // Fruit hierarchy: pivot (on the stem tip) → body (scaled about its centre) → meshes.
    this.fruitPivot.rotation.set(0, FRUIT_YAW, FRUIT_PITCH, "YZX");
    this.toFruit = this.fruitPivot.quaternion.clone().invert();
    this.fruitBody.position.x = FRUIT_LENGTH / 2;
    const inner = new Group();
    inner.position.x = -FRUIT_LENGTH / 2;
    const fruit = new Mesh(a.fruit, a.materials.fruit);
    fruit.name = "fruit";
    fruit.castShadow = true;
    fruit.receiveShadow = true;
    // Bite patches share the fruit's buffers; each plant has its own draw range.
    const biteGeometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(a.bites.geometry.attributes)) biteGeometry.setAttribute(name, attribute);
    biteGeometry.setIndex(a.bites.geometry.index);
    biteGeometry.boundingSphere = a.bites.geometry.boundingSphere;
    biteGeometry.setDrawRange(0, 0);
    this.bites = new Mesh(biteGeometry, a.materials.fruit);
    this.bites.name = "bites";
    this.bites.visible = false;
    this.biteEnds = a.bites.ends;
    this.eyes = CartoonEyes.from(a.eyes, a.materials.fruit);
    const muzzle = new Object3D();
    muzzle.name = "muzzle";
    muzzle.position.set(FRUIT_LENGTH + 0.03, profile(1).y, 0);
    this.muzzleMarker = muzzle;
    inner.add(fruit, this.bites, this.eyes.pupils, this.eyes.lidPivot, muzzle);
    this.fruitBody.add(inner);
    this.fruitPivot.add(this.fruitBody);
    this.stem.tip.add(this.fruitPivot);

    this.content.add(this.soil, this.foliage, this.stem.mesh);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  lookAt(direction: Vector3): void {
    this.eyes.lookAt(direction.clone().applyQuaternion(this.toFruit));
  }

  override setHealth(fraction: number): void {
    super.setHealth(fraction);
    if (this.health < 1) this.ownMaterials();
    // One bitten patch per fifth of health lost.
    const bites = Math.min(this.biteEnds.length, Math.floor((1 - this.health) * 5 + 1e-6));
    this.bites.visible = bites > 0;
    this.bites.geometry.setDrawRange(0, bites > 0 ? this.biteEnds[bites - 1]! : 0);
  }

  protected override onPoke(): void {
    this.eyes.blink();
    this.lookAt(LOOKS[2]!);
    this.nextLook = 1.6;
  }

  protected override onAlert(): void {
    // Spotted something: a quick double take.
    this.eyes.blink(true);
  }

  protected override onHurt(): void {
    this.ownMaterials();
    this.hurtFlash = 1;
    this.eyes.blink();
  }

  protected override onDie(): void {
    this.ownMaterials();
    this.eyes.autoBlink = false;
    this.hurtFlash = 1;
  }

  protected override onSettle(): void {
    // pose() has already set the lids for the current mood; snap to them.
    this.eyes.settle();
  }

  private ownMaterials(): void {
    if (this.own) return;
    const a = assets();
    const own = { fruit: MATERIALS.fruit(), foliage: MATERIALS.foliage(), stem: MATERIALS.stem() };
    const swap = new Map<Material, Material>([
      [a.materials.fruit, own.fruit],
      [a.materials.foliage, own.foliage],
      [a.materials.stem, own.stem],
    ]);
    this.content.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const replacement = swap.get(mesh.material as Material);
      if (replacement) mesh.material = replacement;
    });
    this.own = own;
  }

  protected pose(f: PlantFrame): void {
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;
    const d = f.death;
    // Defeat: a shocked shudder, a deflating flop, then it sinks into the soil.
    const shock = d > 0 ? 1 - window01(d, 0.1, 0.25) : 0;
    const collapse = easeInOutSine(window01(d, 0.12, 0.5));
    const sink = Math.pow(window01(d, 0.6, 0.4), 2);
    const shudder = d > 0 ? Math.sin(t * 55) * 0.06 * shock : 0;
    const wilt = Math.max(f.wilt, collapse);

    // Planting timeline: soil heaps up, leaves unfurl, the stem springs up,
    // the fruit pops on with a squash, then the eyes open.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const leafT = growing ? easeOutBack(window01(g, 0.1, 0.5), 2.4) : 1;
    const stemT = growing ? easeOutBack(window01(g, 0.28, 0.45), 1.8) : 1;
    const fruitT = growing ? easeOutElastic(window01(g, 0.5, 0.65), 0.9) : 1;
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));
    // Wilting leaves flatten and spread; a bite shakes them.
    const leafFlat = 1 - 0.38 * f.wilt - 0.5 * collapse;
    this.foliage.scale.set(Math.max(1e-3, leafT * (1 + 0.07 * wilt)), Math.max(1e-3, leafT * leafFlat), Math.max(1e-3, leafT * (1 + 0.07 * wilt)));
    this.foliage.rotation.y = (1 - leafT) * -0.9 + Math.sin(t * 31) * f.flinch * 0.12;
    const stemS = Math.max(1e-3, stemT);
    this.stem.bones[0]!.scale.set(stemS, stemS * (1 - 0.08 * f.wilt), stemS);

    const awake = (!growing || g > 0.92) && d < 0.62;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake && d === 0;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[2]!);
        this.nextLook = 1.8;
      }
    }

    // Stem: idle sway, poke wobble, a ready lean when a threat is near, the
    // shot's wind-up and recoil, flinches, a wilting sag and the final flop.
    const sway = (phase: number, amp: number) => Math.sin(t * 1.15 - phase) * amp * m;
    const ready = f.alert ? -0.035 : 0;
    const back = f.charge * 0.05 + f.recoil * 0.16 + f.flinch * 0.16;
    const bones = this.stem.bones;
    bones[1]!.rotation.z = sway(0, 0.035) + f.wobble * 0.12 + ready * 0.6 + back * 0.7 - 0.04 * f.wilt - 0.3 * collapse + shudder;
    bones[2]!.rotation.z = sway(0.6, 0.045) + f.wobble * 0.16 + ready + back - 0.06 * f.wilt - 0.5 * collapse;
    bones[3]!.rotation.z = sway(1.2, 0.05) + f.wobble * 0.2 + ready + back * 1.3 - 0.08 * f.wilt - 0.55 * collapse - shudder;
    bones[1]!.rotation.x = Math.sin(t * 0.8) * 0.03 * m + f.wobble * 0.08 + 0.12 * collapse;
    bones[2]!.rotation.x = Math.sin(t * 0.8 - 0.7) * 0.035 * m;
    bones[3]!.rotation.x = Math.sin(t * 0.8 - 1.4) * 0.04 * m - f.wobble * 0.1 - 0.1 * collapse;

    // Fruit: breathing, squash, swelling before a shot, recoil, droop.
    const breath = Math.sin(t * (1.9 - 0.5 * f.wilt)) * m * (1 - 0.5 * f.wilt);
    const squash = f.squash * 0.07;
    const pop = Math.max(1e-3, fruitT);
    const swell = f.charge * 0.16;
    const deflate = 1 - 0.38 * collapse + Math.sin(t * 24) * 0.04 * collapse * (1 - sink);
    this.fruitBody.scale.set(
      pop * deflate * (1 + 0.02 * breath - squash - f.charge * 0.1),
      pop * deflate * (1 - 0.015 * breath + squash * 0.8 + swell),
      pop * deflate * (1 + 0.025 * breath + squash * 0.8 + swell),
    );
    this.fruitPivot.rotation.z =
      FRUIT_PITCH + 0.03 * breath + f.wobble * 0.06 + f.charge * 0.1 + f.recoil * 0.32 + f.flinch * 0.2 - 0.3 * f.wilt - 0.75 * collapse;
    this.fruitPivot.rotation.y = FRUIT_YAW + f.flinch * 0.22 + shudder;

    // Sinking away at the end of the defeat animation.
    this.content.position.y = -0.55 * sink;
    this.content.scale.setScalar(Math.max(1e-3, 1 - 0.65 * sink));

    // Colour: fade towards straw as it wilts, with a pale flash when bitten.
    this.hurtFlash = Math.max(0, this.hurtFlash - f.dt * 6);
    if (this.own) {
      this.own.fruit.color.copy(WHITE).lerp(WILT_TINT.fruit, wilt);
      this.own.foliage.color.copy(WHITE).lerp(WILT_TINT.foliage, wilt);
      this.own.stem.color.copy(WHITE).lerp(WILT_TINT.stem, wilt);
      const flash = this.hurtFlash * this.hurtFlash * 0.3;
      this.own.fruit.emissive.copy(WILT_GLOW.fruit).multiplyScalar(wilt * 1.2).add(_flash.setRGB(flash, flash * 0.85, flash * 0.8));
      this.own.foliage.emissive.copy(WILT_GLOW.foliage).multiplyScalar(wilt * 1.6).add(_flash.setRGB(flash * 0.5, flash * 0.45, flash * 0.3));
      this.own.stem.emissive.copy(WILT_GLOW.stem).multiplyScalar(wilt * 1.2);
    }

    // Eyes: mood sets the lids; tired when wilting; tracking a threat when one is near.
    const tired = 1 - 0.35 * f.wilt;
    const deathLids = d > 0 ? (1 - collapse) * (1 + shock * 0.15) : 1;
    this.eyes.baseOpenness = awake ? Math.min(1, MOOD_OPENNESS[f.mood] * (f.mood === "surprised" ? 1 : tired) * deathLids) : 0;
    const threat = this.threat;
    if (awake && threat && d === 0) {
      this.lookAt(_look.copy(threat).sub(HEAD));
      this.nextLook = 0.8;
    } else if (awake && m > 0 && d === 0) {
      this.nextLook -= f.dt;
      if (this.nextLook <= 0) {
        const r = Math.random();
        const look = LOOKS[Math.floor(r * LOOKS.length)]!;
        // A wilting plant keeps its eyes down.
        this.lookAt(_look.copy(look).add(new Vector3(0, -0.7 * f.wilt, 0)));
        this.nextLook = 2.2 + Math.random() * 3.5;
      }
    }
    this.eyes.update(f.dt, Math.max(m, f.alert ? 1 : 0));
  }

  dispose(): void {
    this.root.removeFromParent();
    this.stem.mesh.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
    this.bites.geometry.dispose();
    if (this.own) {
      this.own.fruit.dispose();
      this.own.foliage.dispose();
      this.own.stem.dispose();
    }
  }
}

export const SEED_BLASTER: PlantSpecies = {
  id: "seed-blaster",
  name: "Seed Blaster",
  blurb: "A bristly squirting cucumber that spits seeds at anything coming down its row.",
  createModel: () => new SeedBlasterModel(),
  fieldScale: 1.25,
  combat: {
    maxHealth: 100,
    attack: { damage: 20, interval: 1.5, projectileSpeed: 11 },
  },
  seed: { cost: 100, cooldown: 5 },
  hitVolumes: [new Box3(new Vector3(-0.2, 0.65, -0.38), new Vector3(1.2, 1.6, 0.38)), new Box3(new Vector3(-0.5, 0, -0.5), new Vector3(0.5, 0.7, 0.5))],
  portrait: {
    camera: new Vector3(2.0, 1.75, 3.0),
    target: new Vector3(0.28, 0.78, 0),
    fov: 30,
  },
};
