import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { blobGeometry, paintGradient, rockGeometry } from "../../geometry/organic.ts";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { cartoon } from "../../render/materials.ts";
import { easeOutBack, easeOutElastic, window01 } from "../../utils/easing.ts";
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
 * springy stem and glares down its lane, ready (in a later phase) to blast
 * seeds at intruders. Heart-shaped, wavy grey-green leaves and small yellow
 * flowers grow from a fresh soil mound.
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
} as const;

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

function assets(): SharedAssets {
  if (shared) return shared;
  const materials = {
    fruit: cartoon({ vertexColors: true, rim: 0.38 }),
    foliage: cartoon({ vertexColors: true, wind: "attribute", doubleSided: true, rim: 0.22 }),
    stem: cartoon({ vertexColors: true, doubleSided: true, rim: 0.3 }),
    soil: cartoon({ vertexColors: true, rim: 0.1 }),
  };
  const eyes = new CartoonEyes(
    { centers: eyeCenters(), radius: EYE_RADIUS, faceAngle: FACE_ANGLE, lid: C.lid, lash: C.lash },
    materials.fruit,
  );
  shared = {
    fruit: buildFruitGeometry(eyes.scleraGeometry),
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

const MOOD_OPENNESS: Record<PlantMood, number> = { idle: 0.86, happy: 0.5, focused: 0.6, surprised: 1 };

export class SeedBlasterModel extends PlantModelBase {
  private readonly soil: Mesh;
  private readonly foliage: Mesh;
  private readonly stem: FlexStem;
  private readonly fruitPivot = new Group();
  private readonly fruitBody = new Group();
  private readonly eyes: CartoonEyes;
  private readonly toFruit: Quaternion;
  private nextLook = 1.5;
  private eyesAwake = true;

  constructor(variant = Math.floor(Math.random() * 3)) {
    super();
    this.growDuration = GROW_SECONDS;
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
    this.eyes = CartoonEyes.from(a.eyes, a.materials.fruit);
    const muzzle = new Object3D();
    muzzle.name = "muzzle";
    muzzle.position.set(FRUIT_LENGTH + 0.03, profile(1).y, 0);
    this.muzzleMarker = muzzle;
    inner.add(fruit, this.eyes.pupils, this.eyes.lidPivot, muzzle);
    this.fruitBody.add(inner);
    this.fruitPivot.add(this.fruitBody);
    this.stem.tip.add(this.fruitPivot);

    this.root.add(this.soil, this.foliage, this.stem.mesh);
    this.lookAt(LOOKS[0]!);
    this.settle();
  }

  lookAt(direction: Vector3): void {
    this.eyes.lookAt(direction.clone().applyQuaternion(this.toFruit));
  }

  protected override onPoke(): void {
    this.eyes.blink();
    this.lookAt(LOOKS[2]!);
    this.nextLook = 1.6;
  }

  protected override onSettle(): void {
    // pose() has already set the lids for the current mood; snap to them.
    this.eyes.settle();
  }

  protected pose(f: PlantFrame): void {
    const g = f.growTime;
    const growing = Number.isFinite(g);
    const m = f.motion;
    const t = f.time;

    // Planting timeline: soil heaps up, leaves unfurl, the stem springs up,
    // the fruit pops on with a squash, then the eyes open.
    const soilT = growing ? easeOutBack(window01(g, 0, 0.22), 2.2) : 1;
    const leafT = growing ? easeOutBack(window01(g, 0.1, 0.5), 2.4) : 1;
    const stemT = growing ? easeOutBack(window01(g, 0.28, 0.45), 1.8) : 1;
    const fruitT = growing ? easeOutElastic(window01(g, 0.5, 0.65), 0.9) : 1;
    this.soil.scale.set(Math.max(1e-3, soilT), Math.max(1e-3, soilT * (growing ? 1 + (1 - soilT) * 0.6 : 1)), Math.max(1e-3, soilT));
    this.foliage.scale.setScalar(Math.max(1e-3, leafT));
    this.foliage.rotation.y = (1 - leafT) * -0.9;
    this.stem.bones[0]!.scale.setScalar(Math.max(1e-3, stemT));

    const awake = !growing || g > 0.92;
    if (awake !== this.eyesAwake) {
      this.eyesAwake = awake;
      this.eyes.autoBlink = awake;
      if (awake) {
        this.eyes.blink(true);
        this.lookAt(LOOKS[2]!);
        this.nextLook = 1.8;
      }
    }

    // Idle life: a springy sway down the stem, a slow breath in the fruit.
    const sway = (phase: number, amp: number) => Math.sin(t * 1.15 - phase) * amp * m;
    const bones = this.stem.bones;
    bones[1]!.rotation.z = sway(0, 0.035) + f.wobble * 0.12;
    bones[2]!.rotation.z = sway(0.6, 0.045) + f.wobble * 0.16;
    bones[3]!.rotation.z = sway(1.2, 0.05) + f.wobble * 0.2;
    bones[1]!.rotation.x = Math.sin(t * 0.8) * 0.03 * m + f.wobble * 0.08;
    bones[2]!.rotation.x = Math.sin(t * 0.8 - 0.7) * 0.035 * m;
    bones[3]!.rotation.x = Math.sin(t * 0.8 - 1.4) * 0.04 * m - f.wobble * 0.1;

    const breath = Math.sin(t * 1.9) * m;
    const squash = f.squash * 0.07;
    const pop = Math.max(1e-3, fruitT);
    this.fruitBody.scale.set(
      pop * (1 + 0.02 * breath - squash),
      pop * (1 - 0.015 * breath + squash * 0.8),
      pop * (1 + 0.025 * breath + squash * 0.8),
    );
    this.fruitPivot.rotation.z = FRUIT_PITCH + 0.03 * breath + f.wobble * 0.06;

    // Eyes: mood sets the lids, a timer wanders the gaze.
    this.eyes.baseOpenness = awake ? MOOD_OPENNESS[f.mood] : 0;
    if (awake && m > 0) {
      this.nextLook -= f.dt;
      if (this.nextLook <= 0) {
        const r = Math.random();
        this.lookAt(LOOKS[Math.floor(r * LOOKS.length)]!);
        this.nextLook = 2.2 + Math.random() * 3.5;
      }
    }
    this.eyes.update(f.dt, m);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.stem.mesh.skeleton.dispose();
    this.eyes.pupils.removeFromParent();
  }
}

export const SEED_BLASTER: PlantSpecies = {
  id: "seed-blaster",
  name: "Seed Blaster",
  blurb: "A bristly squirting cucumber that keeps its nozzle trained on the gate.",
  createModel: () => new SeedBlasterModel(),
  fieldScale: 1.25,
  hitVolumes: [new Box3(new Vector3(-0.2, 0.65, -0.38), new Vector3(1.2, 1.6, 0.38)), new Box3(new Vector3(-0.5, 0, -0.5), new Vector3(0.5, 0.7, 0.5))],
  portrait: {
    camera: new Vector3(2.0, 1.75, 3.0),
    target: new Vector3(0.28, 0.78, 0),
    fov: 30,
  },
};
