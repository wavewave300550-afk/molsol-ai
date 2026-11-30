import { Group } from "three";
import type { GroundRect, GridLayout } from "../grid/GridLayout.ts";
import { PALETTE } from "../theme/palette.ts";
import type { Random } from "../utils/random.ts";
import type { AmbientMotion } from "./AmbientMotion.ts";
import type { BlobShadows } from "./BlobShadows.ts";
import { createPicketFence } from "./props/fence.ts";
import { createRock, createSignpost } from "./props/misc.ts";
import { createBush, createFlowerPatch, createGrassTufts, createPine, createTree } from "./props/plants.ts";

export interface SceneryContext {
  layout: GridLayout;
  rng: Random;
  motion: AmbientMotion;
  shadows: BlobShadows;
  /** Areas scenery must stay out of. */
  house: GroundRect;
  road: GroundRect;
  /** Distance from the tile edge to the outside of the curb. */
  curbOuter: number;
}

const inside = (r: GroundRect, x: number, z: number, pad = 0) =>
  x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad;

/**
 * Decoration around the playfield: the back fence, a tree line, bushes, flower
 * beds, rocks and grass. Everything tall stays behind the field or off to the
 * sides, and the strip in front is kept low so no prop hides a tile.
 */
export function createScenery(ctx: SceneryContext): { root: Group; backFenceZ: number } {
  const { layout, rng, motion, shadows, road } = ctx;
  const b = layout.bounds;
  const root = new Group();
  root.name = "scenery";
  const field: GroundRect = {
    minX: b.minX - ctx.curbOuter,
    maxX: b.maxX + ctx.curbOuter,
    minZ: b.minZ - ctx.curbOuter,
    maxZ: b.maxZ + ctx.curbOuter,
  };

  // Back fence, from beyond the house to the road.
  const backFenceZ = field.minZ - 0.9;
  const fenceStart = -26;
  const fence = createPicketFence(road.minX - 0.4 - fenceStart, rng);
  fence.position.set(fenceStart, 0, backFenceZ);
  root.add(fence);

  // Tree line behind the fence; pines take over on the wild side of the road.
  const roadMid = (road.minX + road.maxX) / 2;
  const roadHalf = (road.maxX - road.minX) / 2;
  for (const [zMin, zMax, step, sizeMin, sizeMax] of [
    [2.4, 4.2, 3.9, 0.95, 1.2],
    [6.0, 8.5, 4.6, 1.1, 1.4],
  ] as const) {
    for (let x = -28; x <= 30; x += step) {
      const tx = x + rng.range(-1, 1);
      if (Math.abs(tx - roadMid) < roadHalf + 1.4) continue;
      const tz = backFenceZ - rng.range(zMin, zMax);
      if (inside(ctx.house, tx, tz, 1.5)) continue;
      const size = rng.range(sizeMin, sizeMax);
      const wild = tx > road.maxX;
      const tree = wild ? createPine(rng, size * 1.1) : createTree(rng, size);
      tree.root.position.set(tx, 0, tz);
      tree.root.rotation.y = rng.range(0, Math.PI * 2);
      root.add(tree.root);
      shadows.add(tx, tz, size * (wild ? 1.6 : 1.9));
      motion.sway(tree.crown, 0.015, rng.range(0.5, 0.8));
    }
  }

  // Bushes peeking over the fence.
  for (let x = -20; x < road.minX - 1; x += rng.range(3.6, 5.2)) {
    const bush = createBush(rng, rng.range(0.8, 1.05));
    bush.position.set(x, 0, backFenceZ - 0.75);
    root.add(bush);
    shadows.add(x, backFenceZ - 0.75, 1.1);
  }

  // Front strip: low flower beds and a couple of corner bushes only.
  const frontZ = field.maxZ + 1.05;
  for (const x of [-6.6, -2.2, 2.4, 6.9]) {
    const patch = createFlowerPatch(rng, rng.int(6, 8), 0.75);
    patch.position.set(x + rng.range(-0.6, 0.6), 0, frontZ + rng.range(-0.15, 0.35));
    patch.children.forEach((f) => motion.sway(f, 0.07, 1.5));
    root.add(patch);
  }
  for (const [x, z, s] of [
    [field.minX - 0.4, frontZ + 0.4, 0.85],
    [field.maxX - 0.4, frontZ + 0.6, 0.7],
  ] as const) {
    const bush = createBush(rng, s);
    bush.position.set(x, 0, z);
    root.add(bush);
    shadows.add(x, z, s * 1.25);
  }

  // Wild side beyond the road.
  const wildX = road.maxX + 0.9;
  for (const [dx, z, s] of [
    [1.0, -3.6, 1.0],
    [2.6, 1.2, 1.25],
    [1.4, 5.4, 0.9],
    [4.4, -1.4, 1.35],
    [4.0, 4.0, 1.1],
    [3.2, -7.2, 1.2],
    [6.5, 1.8, 1.4],
    [1.2, 9.5, 1.1],
  ] as const) {
    const pine = createPine(rng, s);
    pine.root.position.set(wildX + dx + 0.6, 0, z);
    root.add(pine.root);
    shadows.add(wildX + dx + 0.6, z, s * 1.5);
    motion.sway(pine.crown, 0.012, rng.range(0.5, 0.8));
  }
  for (const [x, z, s] of [
    [wildX + 0.2, -0.9, 0.85],
    [wildX + 0.3, 3.3, 0.7],
    [wildX + 0.1, 7.2, 0.8],
  ] as const) {
    const rock = createRock(rng, s);
    rock.position.set(x, 0, z);
    root.add(rock);
    shadows.add(x, z, s * 0.9);
  }
  const sign = createSignpost();
  sign.position.set(road.maxX + 0.7, 0, field.maxZ + 0.2);
  sign.rotation.y = -0.35;
  root.add(sign);

  // Rocks and bushes on the home side.
  for (const [x, z, s] of [
    [field.minX - 1.1, field.minZ + 0.4, 0.55],
    [ctx.house.minX - 0.6, ctx.house.maxZ + 0.4, 0.75],
  ] as const) {
    const rock = createRock(rng, s);
    rock.position.set(x, 0, z);
    root.add(rock);
    shadows.add(x, z, s * 0.9);
  }

  // Grass tufts everywhere that is not lawn, road or house; denser on the wild side.
  const tufts: { x: number; z: number; scale?: number; color?: number }[] = [];
  let attempts = 0;
  while (tufts.length < 520 && attempts++ < 6000) {
    const x = rng.range(-30, 32);
    const z = rng.range(-22, 18);
    if (inside(field, x, z, 0.35) || inside(ctx.house, x, z, -0.3)) continue;
    if (x > road.minX - 0.1 && x < road.maxX + 0.1) continue;
    const wild = x > road.maxX;
    if (!wild && rng.chance(0.45)) continue;
    tufts.push({
      x,
      z,
      scale: wild ? rng.range(1.1, 1.7) : rng.range(0.8, 1.15),
      color: wild ? PALETTE.wildGrassDeep : PALETTE.grassTuft,
    });
  }
  root.add(createGrassTufts(rng, tufts));

  return { root, backFenceZ };
}
