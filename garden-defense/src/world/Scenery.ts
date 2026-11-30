import { Group, type Object3D } from "three";
import type { GridLayout, GroundRect } from "../grid/GridLayout.ts";
import { blobGeometry, paintGradient } from "../geometry/organic.ts";
import type { Random } from "../utils/random.ts";
import type { BlobShadows } from "./BlobShadows.ts";
import type { EnemyEntranceInfo } from "./EnemyEntrance.ts";
import { part, painted } from "./props/common.ts";
import { createPicketFence } from "./props/fence.ts";
import { createFlower } from "./props/flowers.ts";
import { BLOSSOM, createBush, createHedge, createPine, createTree, LEAFY, LEAFY_ALT } from "./props/foliage.ts";
import { createFlowerBed, createFlowerpot, createRocks } from "./props/garden.ts";
import type { TuftBatch } from "./props/grass.ts";

export interface SceneryContext {
  layout: GridLayout;
  rng: Random;
  shadows: BlobShadows;
  tufts: TuftBatch;
  entrance: EnemyEntranceInfo;
  /** Ground the house zone already uses. */
  house: GroundRect;
  curbOuter: number;
  backFenceZ: number;
}

const inside = (r: GroundRect, x: number, z: number, pad = 0) =>
  x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad;

/**
 * Everything around the lawn that is not the house or the enemy entrance:
 * the back fence and hedge, a tree line, the low front flower border, the
 * wild side beyond the gate, and grass everywhere. Tall things only ever
 * stand behind the field or off to its sides; the front border stays low,
 * so nothing covers a tile from the camera.
 */
export function createScenery(ctx: SceneryContext): { root: Group; props: Object3D[] } {
  const { layout, rng, shadows, tufts, entrance } = ctx;
  const b = layout.bounds;
  const root = new Group();
  root.name = "scenery";
  const props: Object3D[] = [];
  const field: GroundRect = {
    minX: b.minX - ctx.curbOuter,
    maxX: b.maxX + ctx.curbOuter,
    minZ: b.minZ - ctx.curbOuter,
    maxZ: b.maxZ + ctx.curbOuter,
  };
  const place = <T extends Object3D>(obj: T, x: number, z: number, shadow = 0, y = 0): T => {
    obj.position.set(x, y, z);
    root.add(obj);
    props.push(obj);
    if (shadow > 0) shadows.add(x, z, shadow);
    return obj;
  };

  // Distance from a ground point to the road's centre line.
  const roadSamples = Array.from({ length: 90 }, (_, i) => entrance.roadCurve.getPointAt(i / 89));
  const roadDistance = (x: number, z: number) => Math.min(...roadSamples.map((p) => Math.hypot(p.x - x, p.z - z)));
  const clearOfRoad = (x: number, z: number, pad: number) => roadDistance(x, z) > entrance.roadWidth / 2 + pad;

  // --- Back boundary: fence, hedge behind it, then a tree line -------------------
  const fenceStart = -28;
  const backFence = createPicketFence(entrance.fenceX - fenceStart, rng);
  place(backFence, fenceStart, ctx.backFenceZ);
  const hedge = createHedge(rng, entrance.fenceX - 0.6 - (ctx.house.minX + 2), 1.05);
  place(hedge, ctx.house.minX + 2, ctx.backFenceZ - 0.85);

  const blossomSpots = new Set([2, 9]);
  let treeIndex = 0;
  for (const [zMin, zMax, step, sMin, sMax] of [
    [2.6, 4.0, 4.3, 0.95, 1.2],
    [6.2, 8.6, 5.0, 1.1, 1.4],
  ] as const) {
    for (let x = -30; x <= 34; x += step) {
      const tx = x + rng.range(-1, 1);
      const tz = ctx.backFenceZ - rng.range(zMin, zMax);
      const size = rng.range(sMin, sMax);
      if (!clearOfRoad(tx, tz, 2.2 * size)) continue;
      if (inside(ctx.house, tx, tz, 1)) continue;
      const wild = tx > entrance.fenceX + 1;
      const kind = wild && rng.chance(0.6) ? "pine" : blossomSpots.has(treeIndex) ? "blossom" : "leafy";
      treeIndex++;
      const tree =
        kind === "pine"
          ? createPine(rng, size * 1.15)
          : createTree(rng, size, kind === "blossom" ? BLOSSOM : rng.chance(0.5) ? LEAFY : LEAFY_ALT);
      tree.rotation.y = rng.range(0, Math.PI * 2);
      place(tree, tx, tz, size * (kind === "pine" ? 1.6 : 2.0));
    }
  }

  // Distant hills for depth.
  for (const [x, z, sx, sy] of [
    [-22, -34, 26, 6],
    [4, -38, 30, 7],
    [30, -33, 22, 5],
  ] as const) {
    const hill = part(
      paintGradient(blobGeometry({ detail: 3, seed: 90 + x, roughness: 0.06, frequency: 0.8 }), 0x8cc96a, 0xb9e58a),
      painted(),
      { castShadow: false },
    );
    hill.scale.set(sx, sy, 10);
    hill.position.set(x, -1.2, z);
    root.add(hill);
  }

  // --- Front border: low clumps and clipped balls only ------------------------
  const frontZ = field.maxZ + 1.05;
  for (const [x0, x1] of [
    [-8.6, -0.7],
    [0.7, 8.6],
  ] as const) {
    place(createFlowerBed(rng, x1 - x0, 1.1), x0, frontZ + 0.25);
  }
  place(createFlowerpot(rng, 1.0, "topiary"), 0, frontZ + 0.3, 0.5);
  place(createFlowerpot(rng, 0.85, "flowers"), -9.35, frontZ + 0.35, 0.45);
  place(createFlowerpot(rng, 0.85, "shrub"), 9.35, frontZ + 0.35, 0.45);

  // --- Inside the gate: corner shrubs and pots ----------------------------------
  const fx = entrance.fenceX;
  place(createBush(rng, 1.0, { blooms: true }), fx - 0.9, field.minZ + 0.3, 1.2);
  place(createBush(rng, 0.9, { blooms: true }), fx - 0.9, field.maxZ - 0.2, 1.1);
  place(createFlowerpot(rng, 0.85, "flowers"), fx - 0.65, entrance.gate.z - 2.15, 0.45);
  place(createFlowerpot(rng, 0.85, "topiary"), fx - 0.65, entrance.gate.z + 2.15, 0.45);

  // --- Wild side beyond the fence -----------------------------------------------
  const wildSpots: [number, number, number, "pine" | "tree" | "bush" | "rocks"][] = [
    [2.2, -4.2, 1.1, "pine"],
    [3.4, 3.4, 1.25, "pine"],
    [6.5, 2.2, 1.35, "tree"],
    [2.0, 6.8, 1.0, "pine"],
    [7.8, -2.6, 1.2, "pine"],
    [5.2, 6.0, 1.3, "tree"],
    [9.5, 3.0, 1.4, "pine"],
    [1.4, 1.8, 0.75, "rocks"],
    [1.2, -2.1, 0.9, "bush"],
    [4.6, -6.6, 0.8, "rocks"],
    [1.6, 9.2, 1.0, "bush"],
  ];
  for (const [dx, z, s, kind] of wildSpots) {
    const x = fx + dx;
    if (!clearOfRoad(x, z, kind === "rocks" || kind === "bush" ? 0.6 : 1.4 * s)) continue;
    if (kind === "pine") place(createPine(rng, s), x, z, s * 1.5);
    else if (kind === "tree") place(createTree(rng, s, rng.chance(0.5) ? LEAFY : LEAFY_ALT), x, z, s * 2);
    else if (kind === "bush") place(createBush(rng, s), x, z, s * 1.2);
    else place(createRocks(rng, s), x, z, s * 0.9);
  }

  // A few home-side rocks.
  place(createRocks(rng, 0.55), field.minX - 0.5, field.minZ - 0.2, 0.5);
  place(createRocks(rng, 0.6), field.maxX + 0.7, frontZ + 0.8, 0.5);

  // --- Meadow details: scattered wild flowers and grass -------------------------
  const blocked = (x: number, z: number) =>
    inside(field, x, z, 0.3) || inside(ctx.house, x, z, -0.2) || !clearOfRoad(x, z, 0.1) || Math.abs(x - fx) < 0.35;
  for (let i = 0, placed = 0; i < 400 && placed < 46; i++) {
    const x = rng.range(-20, fx + 10);
    const z = rng.range(ctx.backFenceZ + 0.3, field.maxZ + 4);
    if (blocked(x, z) || Math.abs(z - frontZ) < 0.9) continue;
    const flower = createFlower(rng, rng.pick(["daisy", "daisy", "cosmos"] as const), 0.55);
    flower.position.set(x, 0, z);
    root.add(flower);
    placed++;
  }

  // Grass: a fringe hugging the curb and fences, plus a general scatter.
  const fringe = (x0: number, z0: number, x1: number, z1: number, outward: [number, number], skip?: (x: number, z: number) => boolean) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.floor(len / 0.42);
    for (let i = 0; i < n; i++) {
      const t = (i + rng.range(0, 1)) / n;
      const off = rng.range(0.05, 0.4);
      const x = x0 + (x1 - x0) * t + outward[0] * off;
      const z = z0 + (z1 - z0) * t + outward[1] * off;
      if (skip?.(x, z)) continue;
      tufts.add({ x, z, scale: rng.range(0.7, 1.05) });
    }
  };
  const laneZs = Array.from({ length: layout.rows }, (_, r) => layout.laneZ(r));
  fringe(field.minX, field.minZ, field.maxX, field.minZ, [0, -1]);
  fringe(field.minX, field.maxZ, field.maxX, field.maxZ, [0, 1]);
  fringe(field.minX, field.minZ, field.minX, field.maxZ, [-1, 0], (_x, z) => Math.abs(z - (layout.centerZ - 0.5)) < 0.8);
  fringe(field.maxX, field.minZ, field.maxX, field.maxZ, [1, 0], (_x, z) => laneZs.some((lz) => Math.abs(z - lz) < 0.75));
  fringe(-26, ctx.backFenceZ, fx, ctx.backFenceZ, [0, 1]);
  fringe(fx, ctx.backFenceZ, fx, field.maxZ + 8, [-1, 0], (_x, z) => Math.abs(z - entrance.gate.z) < 1.9);
  fringe(fx, ctx.backFenceZ, fx, field.maxZ + 8, [1, 0], (_x, z) => Math.abs(z - entrance.gate.z) < 2.3);

  for (let i = 0, placed = 0; i < 9000 && placed < 640; i++) {
    const x = rng.range(-30, fx + 16);
    const z = rng.range(-22, 18);
    if (blocked(x, z)) continue;
    const wild = x > fx;
    if (!wild && rng.chance(0.4)) continue;
    tufts.add({
      x,
      z,
      scale: wild ? rng.range(1.1, 1.6) : rng.range(0.8, 1.15),
      tint: wild ? 0xd6f0c8 : 0xffffff,
    });
    placed++;
  }

  return { root, props };
}
