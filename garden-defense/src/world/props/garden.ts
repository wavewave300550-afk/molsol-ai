import {
  type BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Shape,
  TorusGeometry,
  Vector2,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { lathe, paintGradient, rockGeometry } from "../../geometry/organic.ts";
import { setSway } from "../../render/bakeStatic.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { block, geo, part, painted } from "./common.ts";
import { createFlower, type FlowerKind } from "./flowers.ts";
import { createBush, createTopiary } from "./foliage.ts";

let potGeometry: BufferGeometry | null = null;

export type PotPlant = "flowers" | "shrub" | "topiary" | "fern";

/** Terracotta pot with a rolled rim, soil and a plant. Origin at the pot's base. */
export function createFlowerpot(rng: Random, size = 1, plant: PotPlant = rng.pick(["flowers", "shrub", "topiary", "fern"] as const)): Group {
  potGeometry ??= lathe(
    [
      [0.0, 0.0],
      [0.2, 0.0],
      [0.23, 0.02],
      [0.29, 0.36],
      [0.34, 0.37],
      [0.35, 0.47],
      [0.3, 0.48],
      [0.28, 0.42],
    ],
    20,
  );
  const root = new Group();
  root.name = "flowerpot";
  const pot = part(potGeometry, rng.chance(0.75) ? PALETTE.terracotta : 0xd9d2c6);
  pot.scale.setScalar(size);
  root.add(pot);
  const soil = part(new CylinderGeometry(0.28, 0.28, 0.04, 16), PALETTE.soil, { castShadow: false });
  soil.scale.setScalar(size);
  soil.position.y = 0.43 * size;
  root.add(soil);

  const top = 0.44 * size;
  if (plant === "flowers") {
    const kind: FlowerKind = rng.pick(["daisy", "cosmos", "tulip"] as const);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rng.range(0, 0.5);
      const flower = createFlower(rng, kind, size * 0.8);
      flower.position.set(Math.cos(a) * 0.13 * size, top, Math.sin(a) * 0.13 * size);
      root.add(flower);
    }
    const leaves = createBush(rng, size * 0.42);
    leaves.position.y = top - 0.04;
    root.add(leaves);
  } else if (plant === "shrub") {
    const bush = createBush(rng, size * 0.55, { blooms: rng.chance(0.6) });
    bush.position.y = top - 0.05;
    root.add(bush);
  } else if (plant === "topiary") {
    const ball = createTopiary(rng, size * 0.95);
    ball.position.y = top - 0.1;
    root.add(ball);
  } else {
    const fern = new Group();
    for (let i = 0; i < 9; i++) {
      const frond = part(geo().sphereLow, i % 2 ? PALETTE.leafAltTop : PALETTE.leaf);
      const a = (i / 9) * Math.PI * 2;
      frond.scale.set(0.34 * size, 0.06 * size, 0.1 * size);
      frond.position.set(Math.cos(a) * 0.2 * size, top + 0.15 * size, Math.sin(a) * 0.2 * size);
      frond.rotation.set(0, -a, 0.55);
      fern.add(frond);
    }
    setSway(fern, 0.05);
    root.add(fern);
  }
  return root;
}

/** Galvanised-blue watering can. */
export function createWateringCan(): Group {
  const root = new Group();
  root.name = "watering-can";
  const body = part(new CylinderGeometry(0.2, 0.22, 0.36, 18), PALETTE.can);
  body.position.y = 0.18;
  const lid = part(new CylinderGeometry(0.17, 0.2, 0.06, 18), 0x7cc0f0);
  lid.position.y = 0.39;
  const spout = part(new CylinderGeometry(0.03, 0.045, 0.5, 8), PALETTE.can);
  spout.rotation.z = -0.9;
  spout.position.set(0.32, 0.32, 0);
  const rose = part(new CylinderGeometry(0.07, 0.04, 0.08, 10), 0x7cc0f0);
  rose.rotation.z = -0.9;
  rose.position.set(0.53, 0.48, 0);
  const handle = part(new TorusGeometry(0.14, 0.025, 6, 16, Math.PI), 0x7cc0f0);
  handle.position.set(-0.02, 0.38, 0);
  root.add(body, lid, spout, rose, handle);
  return root;
}

/** Stone birdbath with a pool of water. */
export function createBirdbath(): Group {
  const root = new Group();
  root.name = "birdbath";
  const pedestal = part(
    lathe(
      [
        [0, 0],
        [0.36, 0],
        [0.36, 0.1],
        [0.2, 0.18],
        [0.13, 0.4],
        [0.12, 0.62],
        [0.18, 0.72],
        [0, 0.72],
      ],
      18,
    ),
    PALETTE.stoneLight,
  );
  const bowl = part(
    lathe(
      [
        [0, 0.68],
        [0.22, 0.7],
        [0.52, 0.8],
        [0.6, 0.92],
        [0.55, 0.95],
        [0.45, 0.88],
        [0, 0.86],
      ],
      22,
    ),
    PALETTE.stoneLight,
  );
  const water = part(new CylinderGeometry(0.46, 0.46, 0.02, 22), PALETTE.water, { castShadow: false });
  water.position.y = 0.9;
  root.add(pedestal, bowl, water);
  return root;
}

/** Rounded mailbox on a post, flag up. */
export function createMailbox(): Group {
  const root = new Group();
  root.name = "mailbox";
  root.add(block(PALETTE.woodDark, [0.16, 1.15, 0.16], [0, 0.575, 0], { rounded: true }));
  root.add(block(PALETTE.woodDark, [0.5, 0.08, 0.3], [0, 1.12, 0]));
  const body = part(new RoundedBoxGeometry(0.66, 0.4, 0.4, 3, 0.18), PALETTE.mailbox);
  body.position.set(0, 1.37, 0);
  root.add(body);
  root.add(block(PALETTE.accentDark, [0.04, 0.32, 0.34], [0.34, 1.36, 0]));
  root.add(block(PALETTE.mailboxFlag, [0.04, 0.38, 0.05], [0.08, 1.62, 0.23]));
  root.add(block(PALETTE.mailboxFlag, [0.22, 0.13, 0.05], [0.16, 1.76, 0.23]));
  return root;
}

/** One to three faceted rocks, some with mossy tops. */
export function createRocks(rng: Random, size = 1): Group {
  const root = new Group();
  root.name = "rocks";
  const count = rng.int(1, 3);
  for (let i = 0; i < count; i++) {
    const s = size * (i === 0 ? 1 : rng.range(0.4, 0.65));
    const mossy = rng.chance(0.45);
    const geometry = paintGradient(rockGeometry(rng.int(1, 8)), PALETTE.rock, mossy ? PALETTE.moss : PALETTE.rockLight, {
      speckle: 0.06,
      seed: i,
      curve: mossy ? 2.2 : 1,
    });
    const rock = part(geometry, painted());
    rock.scale.set(s * rng.range(0.5, 0.7), s * rng.range(0.45, 0.6), s * rng.range(0.45, 0.62));
    rock.rotation.y = rng.range(0, Math.PI * 2);
    rock.position.set(i === 0 ? 0 : rng.range(-0.6, 0.6) * size, s * 0.12, i === 0 ? 0 : rng.range(-0.5, 0.5) * size);
    root.add(rock);
  }
  return root;
}

const stoneShapes: BufferGeometry[] = [];

/** Irregular, softly bevelled flagstone, about 1 unit across. */
function flagstone(variant: number): BufferGeometry {
  if (stoneShapes[variant]) return stoneShapes[variant]!;
  const shape = new Shape();
  const corners = 6 + (variant % 3);
  const pts: Vector2[] = [];
  for (let i = 0; i < corners; i++) {
    const a = (i / corners) * Math.PI * 2;
    const r = 0.42 + (((variant * 7 + i * 13) % 10) / 10) * 0.12;
    pts.push(new Vector2(Math.cos(a) * r, Math.sin(a) * r));
  }
  // Round the corners with quadratic curves through edge midpoints.
  const mid = (a: Vector2, b: Vector2) => a.clone().add(b).multiplyScalar(0.5);
  const start = mid(pts[corners - 1]!, pts[0]!);
  shape.moveTo(start.x, start.y);
  for (let i = 0; i < corners; i++) {
    const p = pts[i]!;
    const m = mid(p, pts[(i + 1) % corners]!);
    shape.quadraticCurveTo(p.x, p.y, m.x, m.y);
  }
  const g = new ExtrudeGeometry(shape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 4,
  });
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  stoneShapes[variant] = g;
  return g;
}

/** Flagstones laid along a list of ground points. */
export function createStonePath(rng: Random, points: readonly [number, number][], size = 0.85): Group {
  const root = new Group();
  root.name = "stone-path";
  for (const [x, z] of points) {
    const stone = part(flagstone(rng.int(0, 5)), rng.pick(PALETTE.flagstones), { castShadow: false });
    const s = size * rng.range(0.85, 1.1);
    stone.scale.set(s, 1, s);
    stone.rotation.y = rng.range(0, Math.PI * 2);
    stone.position.set(x + rng.range(-0.06, 0.06), 0.02, z + rng.range(-0.06, 0.06));
    root.add(stone);
  }
  return root;
}

/** Small solar garden light: a post with a glowing cap. */
export function createGardenLight(): Group {
  const root = new Group();
  root.name = "garden-light";
  root.add(block(0x4b4f5c, [0.07, 0.5, 0.07], [0, 0.25, 0]));
  root.add(block(PALETTE.lantern, [0.16, 0.14, 0.16], [0, 0.56, 0], { rounded: true, castShadow: false }));
  root.add(block(0x4b4f5c, [0.2, 0.05, 0.2], [0, 0.65, 0]));
  return root;
}

/**
 * A raised border bed along local +X: dark soil, a pebble edging and a dense,
 * low planting of mixed flowers with a few flowering shrubs. Stays under
 * ~0.9 units tall so it never hides the lawn behind it.
 */
export function createFlowerBed(rng: Random, length: number, depth = 1.1): Group {
  const root = new Group();
  root.name = "flower-bed";
  root.add(block(PALETTE.soil, [length, 0.16, depth], [length / 2, 0.08, 0], { rounded: true, castShadow: false }));
  // Pebble edging.
  const perimeter: [number, number][] = [];
  const stepAlong = 0.32;
  for (let x = 0.1; x < length; x += stepAlong) perimeter.push([x, -depth / 2], [x, depth / 2]);
  for (let z = -depth / 2 + stepAlong; z < depth / 2; z += stepAlong) perimeter.push([0, z], [length, z]);
  for (const [x, z] of perimeter) {
    const pebble = part(geo().sphereLow, rng.pick(PALETTE.flagstones), { castShadow: false });
    pebble.scale.set(rng.range(0.15, 0.2), rng.range(0.09, 0.12), rng.range(0.13, 0.17));
    pebble.position.set(x, 0.1, z);
    pebble.rotation.y = rng.range(0, Math.PI);
    root.add(pebble);
  }
  // Two staggered rows of flowers, grouped in drifts of one kind.
  const kinds: FlowerKind[] = ["tulip", "daisy", "lavender", "cosmos", "allium"];
  let kind = rng.pick(kinds);
  for (let x = 0.3; x < length - 0.2; x += 0.3) {
    if (rng.chance(0.18)) kind = rng.pick(kinds);
    for (const row of [-0.22, 0.2]) {
      if (rng.chance(0.15)) continue;
      const flower = createFlower(rng, kind, rng.range(0.9, 1.15));
      flower.position.set(x + rng.range(-0.08, 0.08), 0.14, row + rng.range(-0.08, 0.08));
      root.add(flower);
    }
  }
  for (const x of [0.55, length - 0.55]) {
    const shrub = createBush(rng, 0.6, { blooms: true });
    shrub.position.set(x, 0.12, 0);
    root.add(shrub);
  }
  return root;
}
