import { Box3, Group, Vector3 } from "three";
import { SCENERY_SEED } from "../config.ts";
import type { GridLayout } from "../grid/GridLayout.ts";
import { bakeStatic } from "../render/bakeStatic.ts";
import { Random } from "../utils/random.ts";
import { AmbientMotion } from "./AmbientMotion.ts";
import { BlobShadows } from "./BlobShadows.ts";
import { createEnemyPath, type EnemyPathInfo, type LaneRoute } from "./EnemyPath.ts";
import { createGround } from "./Ground.ts";
import { createHouseZone, type HouseZoneInfo } from "./HouseZone.ts";
import { createScenery } from "./Scenery.ts";

/** Distance from the tile edge to the outside of the curb (bed margin + curb thickness). */
export const CURB_OUTER = 0.67;

export interface EnvironmentInfo {
  readonly root: Group;
  /** Idle animation for scenery; register it as a system. */
  readonly motion: AmbientMotion;
  readonly house: HouseZoneInfo;
  readonly enemyPath: EnemyPathInfo;
  /** One route per lane, from the enemy spawn to the house. */
  readonly lanes: readonly LaneRoute[];
  /** World points the camera keeps framed. */
  readonly focusPoints: Vector3[];
  /** The must-see subset of `focusPoints`: the lawn and its curb. */
  readonly coreFocusPoints: Vector3[];
  /** Volume the sun's shadow map has to cover. */
  readonly shadowArea: Box3;
}

/** Builds all static scenery around the grid. Deterministic for a given seed. */
export function createEnvironment(layout: GridLayout, seed = SCENERY_SEED): EnvironmentInfo {
  const rng = new Random(seed);
  const motion = new AmbientMotion();
  const root = new Group();
  root.name = "environment";

  const shadows = new BlobShadows();
  const enemyPath = createEnemyPath(layout, rng);
  const house = createHouseZone(layout, rng, motion, shadows);
  const scenery = createScenery({
    layout,
    rng,
    motion,
    shadows,
    house: house.bounds,
    road: enemyPath.road,
    curbOuter: CURB_OUTER,
  });
  const ground = createGround({ wildStartX: enemyPath.road.maxX + 0.4 });
  root.add(ground, shadows.build(), enemyPath.root, house.root, scenery.root);
  // Everything that does not animate is merged per material to save draw calls.
  bakeStatic(root);

  const b = layout.bounds;
  const front = b.maxZ + CURB_OUTER + 0.9;
  // The lawn with its curb, which must always be fully visible.
  const coreFocusPoints = [
    new Vector3(b.minX - CURB_OUTER, 0, b.maxZ + CURB_OUTER),
    new Vector3(b.maxX + CURB_OUTER, 0, b.maxZ + CURB_OUTER),
    new Vector3(b.minX - CURB_OUTER, 0, b.minZ - CURB_OUTER),
    new Vector3(b.maxX + CURB_OUTER, 0, b.minZ - CURB_OUTER),
    new Vector3(b.minX - CURB_OUTER, 0.6, b.maxZ + CURB_OUTER + 0.4),
  ];
  const roadMid = (enemyPath.road.minX + enemyPath.road.maxX) / 2;
  const focusPoints = [
    ...coreFocusPoints,
    // The fence top behind the back row, and a strip in front of the field.
    new Vector3(b.minX, 1.3, scenery.backFenceZ),
    new Vector3(b.maxX, 1.3, scenery.backFenceZ),
    new Vector3(layout.centerX, 0, front),
    // The near half of the enemy road; the wild side beyond may crop.
    new Vector3(roadMid + 0.6, 0, b.maxZ),
    new Vector3(roadMid + 0.6, 0, b.minZ),
    ...house.focus,
  ];

  const shadowArea = new Box3(new Vector3(-22, 0, b.minZ - 12), new Vector3(enemyPath.road.maxX + 8, 8, b.maxZ + 6));

  return { root, motion, house, enemyPath, lanes: enemyPath.lanes, focusPoints, coreFocusPoints, shadowArea };
}
