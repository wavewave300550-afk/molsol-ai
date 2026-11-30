import { Group, Vector3 } from "three";
import type { GroundRect, GridLayout } from "../grid/GridLayout.ts";
import type { Random } from "../utils/random.ts";
import type { AmbientMotion } from "./AmbientMotion.ts";
import type { BlobShadows } from "./BlobShadows.ts";
import { createHouse, type HouseInfo } from "./props/house.ts";
import { createMailbox, createPlanter, createSteppingStone } from "./props/misc.ts";
import { createBush, createFlowerPatch, createTree } from "./props/plants.ts";

export interface HouseZoneInfo {
  readonly root: Group;
  readonly house: HouseInfo;
  /** Ground area taken by the house and its yard (keep scenery out of it). */
  readonly bounds: GroundRect;
  /** Points the camera should keep on screen. */
  readonly focus: readonly Vector3[];
}

/**
 * The player's base on the left: a cottage facing the lawn, with a front step,
 * stepping stone, planters, flower beds and a mailbox.
 */
export function createHouseZone(
  layout: GridLayout,
  rng: Random,
  motion: AmbientMotion,
  shadows: BlobShadows,
): HouseZoneInfo {
  const b = layout.bounds;
  const root = new Group();
  root.name = "house-zone";

  const width = 4.4;
  const depth = 6.2;
  const gapToLawn = 2.2;
  const lawnEdge = b.minX - 0.67; // outer edge of the curb
  const frontWall = lawnEdge - gapToLawn;
  const cx = frontWall - width / 2;
  const cz = layout.centerZ - 0.4;

  const house = createHouse(rng, { width, depth });
  house.root.position.set(cx, 0, cz);
  root.add(house.root);
  shadows.add(cx + 0.3, cz, width * 0.75, depth / width);

  /** Adds a prop at ground level, with an optional contact shadow of `shadow` radius. */
  const place = <T extends Group>(obj: T, x: number, z: number, shadow = 0): T => {
    obj.position.set(x, 0, z);
    root.add(obj);
    if (shadow > 0) shadows.add(x, z, shadow);
    return obj;
  };

  // Path from the door to the lawn.
  place(createSteppingStone(rng, 1.05), frontWall + 1.55, cz + 0.1);

  // Planters either side of the step.
  place(createPlanter(rng), frontWall + 0.55, cz - 1.15, 0.55);
  place(createPlanter(rng), frontWall + 0.55, cz + 1.15, 0.55);

  // Bushes hugging the corners, flower beds along the camera-facing wall.
  place(createBush(rng, 0.95), frontWall + 0.2, cz - depth / 2 - 0.35, 1.2);
  place(createBush(rng, 0.8), frontWall + 0.2, cz + depth / 2 + 0.4, 1.0);
  place(createBush(rng, 1.0), cx - width / 2 - 0.4, cz + depth / 2 + 0.3, 1.25);
  for (const dx of [-1.15, 1.0]) {
    const patch = place(createFlowerPatch(rng, 6, 0.55), cx + dx, cz + depth / 2 + 0.75);
    patch.children.forEach((f) => motion.sway(f, 0.07, 1.6));
  }

  // A shade tree behind the house.
  const tree = createTree(rng, 1.15);
  place(tree.root, cx - 1.2, cz - depth / 2 - 2.1, 2.0);
  motion.sway(tree.crown, 0.018, 0.7);

  place(createMailbox(), frontWall + 1.25, cz + depth / 2 + 2.0, 0.5);

  const top = house.height;
  return {
    root,
    house,
    bounds: { minX: cx - width / 2 - 1, maxX: lawnEdge, minZ: cz - depth / 2 - 1, maxZ: cz + depth / 2 + 2.3 },
    focus: [
      new Vector3(cx - 0.4, 0, cz + depth / 2 + 0.5),
      new Vector3(cx - 0.4, top - 1.2, cz),
    ],
  };
}
