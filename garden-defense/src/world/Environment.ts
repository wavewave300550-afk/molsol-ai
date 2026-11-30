import { Box3, Group, type Object3D, Vector3 } from "three";
import { SCENERY_SEED } from "../config.ts";
import type { System } from "../core/System.ts";
import type { GridLayout } from "../grid/GridLayout.ts";
import { bakeStatic } from "../render/bakeStatic.ts";
import { Random } from "../utils/random.ts";
import { BlobShadows } from "./BlobShadows.ts";
import { Butterflies } from "./Butterflies.ts";
import { ChimneySmoke } from "./ChimneySmoke.ts";
import { createEnemyEntrance, type EnemyEntranceInfo, type LaneRoute } from "./EnemyEntrance.ts";
import { createGround } from "./Ground.ts";
import { createHouseZone, type HouseZoneInfo } from "./HouseZone.ts";
import { TuftBatch } from "./props/grass.ts";
import { createScenery } from "./Scenery.ts";
import { Wind } from "./Wind.ts";

/** Distance from the tile edge to the outside of the curb (bed margin + curb thickness). */
export const CURB_OUTER = 0.67;

/** A decoration's bounds, used to prove it never hides a tile from the camera. */
export interface Obstacle {
  readonly name: string;
  readonly box: Box3;
}

export interface EnvironmentInfo {
  readonly root: Group;
  readonly wind: Wind;
  readonly butterflies: Butterflies;
  readonly smoke: ChimneySmoke;
  /** Per-frame systems for the living details (wind, butterflies, smoke). */
  readonly systems: readonly System[];
  readonly house: HouseZoneInfo;
  readonly entrance: EnemyEntranceInfo;
  /** One route per lane, from the road through the gate to the house. */
  readonly lanes: readonly LaneRoute[];
  /** World points the camera keeps framed. */
  readonly focusPoints: Vector3[];
  /** The must-see subset of `focusPoints`: the lawn and its curb. */
  readonly coreFocusPoints: Vector3[];
  /** Volume the sun's shadow map has to cover. */
  readonly shadowArea: Box3;
  /** Bounds of every standing decoration, captured before batching. */
  readonly obstacles: readonly Obstacle[];
  /** Draw calls the static scenery costs after batching. */
  readonly staticBatches: number;
}

/** Builds the whole backyard around the grid. Deterministic for a given seed. */
export function createEnvironment(layout: GridLayout, seed = SCENERY_SEED): EnvironmentInfo {
  const rng = new Random(seed);
  const shadows = new BlobShadows();
  const tufts = new TuftBatch();
  const root = new Group();
  root.name = "environment";

  const b = layout.bounds;
  const backFenceZ = b.minZ - CURB_OUTER - 0.9;
  const entrance = createEnemyEntrance(layout, rng, { curbOuter: CURB_OUTER, backFenceZ });
  const house = createHouseZone(layout, rng, shadows, CURB_OUTER);
  const scenery = createScenery({
    layout,
    rng,
    shadows,
    tufts,
    entrance,
    house: house.bounds,
    curbOuter: CURB_OUTER,
    backFenceZ,
  });
  for (const side of [-1, 1]) shadows.add(entrance.gate.x, entrance.gate.z + side * 1.6, 0.45);
  const ground = createGround({ wildStartX: entrance.fenceX + 0.3 });
  root.add(ground, entrance.root, house.root, scenery.root);

  // Record decoration bounds before batching merges them away.
  root.updateMatrixWorld(true);
  const standing: Object3D[] = [...house.props, ...scenery.props, ...entrance.root.children];
  const obstacles: Obstacle[] = [];
  for (const obj of standing) {
    const box = new Box3().setFromObject(obj);
    if (box.isEmpty() || box.max.y - box.min.y < 0.12) continue;
    obstacles.push({ name: obj.name || obj.type, box });
  }

  const { batches } = bakeStatic(root);
  root.add(shadows.build(), tufts.build(rng));

  // Living details.
  const wind = new Wind();
  const frontZ = b.maxZ + CURB_OUTER + 1.05;
  const butterflies = new Butterflies(rng, [
    { center: new Vector3(-2.5, 1.1, frontZ + 0.75), radius: new Vector3(2.2, 0.25, 0.5) },
    { center: new Vector3(house.houseCenter.x + 0.3, 1.3, house.houseCenter.z + house.house.depth / 2 + 1.5), radius: new Vector3(1.3, 0.3, 0.6) },
    { center: new Vector3(entrance.fenceX + 2.2, 1.5, entrance.gate.z - 3.2), radius: new Vector3(1.0, 0.35, 1.2) },
  ]);
  const smoke = new ChimneySmoke(house.chimneyTop);
  root.add(butterflies.root, smoke.root);

  const coreFocusPoints = [
    new Vector3(b.minX - CURB_OUTER, 0, b.maxZ + CURB_OUTER),
    new Vector3(b.maxX + CURB_OUTER, 0, b.maxZ + CURB_OUTER),
    new Vector3(b.minX - CURB_OUTER, 0, b.minZ - CURB_OUTER),
    new Vector3(b.maxX + CURB_OUTER, 0, b.minZ - CURB_OUTER),
    new Vector3(b.minX - CURB_OUTER, 0.6, b.maxZ + CURB_OUTER + 0.4),
  ];
  const focusPoints = [
    ...coreFocusPoints,
    // Fence top behind the back row, and the low flower border in front.
    new Vector3(b.minX, 1.3, backFenceZ),
    new Vector3(b.maxX, 1.3, backFenceZ),
    new Vector3(layout.centerX, 0, frontZ + 0.5),
    // The garden gate and the road just beyond it.
    new Vector3(entrance.fenceX + 2.4, 0, entrance.gate.z + 1.8),
    new Vector3(entrance.fenceX + 0.4, 3.3, entrance.gate.z),
    ...house.focus,
  ];

  const shadowArea = new Box3(
    new Vector3(house.bounds.minX - 3, 0, backFenceZ - 10),
    new Vector3(entrance.fenceX + 10, 8, frontZ + 4),
  );

  return {
    root,
    wind,
    butterflies,
    smoke,
    systems: [wind, butterflies, smoke],
    house,
    entrance,
    lanes: entrance.lanes,
    focusPoints,
    coreFocusPoints,
    shadowArea,
    obstacles,
    staticBatches: batches,
  };
}
