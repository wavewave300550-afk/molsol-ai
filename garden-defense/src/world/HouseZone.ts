import { type Object3D, Group, Vector3 } from "three";
import type { GridLayout, GroundRect } from "../grid/GridLayout.ts";
import type { Random } from "../utils/random.ts";
import type { BlobShadows } from "./BlobShadows.ts";
import { createFlowerClump } from "./props/flowers.ts";
import { BLOSSOM, createBush, createTree } from "./props/foliage.ts";
import {
  createBirdbath,
  createFlowerpot,
  createGardenLight,
  createMailbox,
  createRocks,
  createStonePath,
  createWateringCan,
} from "./props/garden.ts";
import { createHouse, type HouseInfo } from "./props/house.ts";

export interface HouseZoneInfo {
  readonly root: Group;
  readonly house: HouseInfo;
  /** World position of the house's footprint centre. */
  readonly houseCenter: Vector3;
  /** Ground taken by the house, deck and yard props (keep other scenery out). */
  readonly bounds: GroundRect;
  /** Where chimney smoke starts, in world space. */
  readonly chimneyTop: Vector3;
  /** Points the camera should keep on screen. */
  readonly focus: readonly Vector3[];
  /** Props to check against the playfield (decorations must never cover a tile). */
  readonly props: readonly Object3D[];
}

/**
 * The player's base on the left: the cottage with its deck, a flagstone path
 * winding from the steps to the mailbox, flower beds, pots, a birdbath and a
 * blossom tree.
 */
export function createHouseZone(
  layout: GridLayout,
  rng: Random,
  shadows: BlobShadows,
  curbOuter: number,
): HouseZoneInfo {
  const b = layout.bounds;
  const root = new Group();
  root.name = "house-zone";
  const props: Object3D[] = [];

  const house = createHouse(rng);
  const lawnEdge = b.minX - curbOuter;
  const stepsX = lawnEdge - 0.85;
  const cx = stepsX - house.frontX;
  const cz = layout.centerZ - 0.5;
  house.root.position.set(cx, 0, cz);
  root.add(house.root);
  props.push(house.root);
  shadows.add(cx + 0.6, cz, house.width * 0.78, house.depth / house.width);

  const place = <T extends Object3D>(obj: T, x: number, z: number, shadow = 0, y = 0): T => {
    obj.position.set(x, y, z);
    root.add(obj);
    props.push(obj);
    if (shadow > 0) shadows.add(x, z, shadow);
    return obj;
  };

  const frontWall = cx + house.width / 2;
  const deckEdge = frontWall + 2.1;
  const southWall = cz + house.depth / 2;

  // Pots on the deck either side of the steps, and at the foot of the steps.
  place(createFlowerpot(rng, 0.9, "flowers"), deckEdge - 0.35, cz - 1.35, 0, 0.42);
  place(createFlowerpot(rng, 0.9, "topiary"), deckEdge - 0.35, cz + 1.35, 0, 0.42);
  place(createFlowerpot(rng, 0.75, "shrub"), stepsX + 0.05, cz - 1.25, 0.45);

  // Flagstone path: off the steps, then south along the house to the mailbox.
  const path: [number, number][] = [
    [stepsX + 0.35, cz + 0.2],
    [stepsX + 0.25, cz + 1.2],
    [stepsX + 0.05, cz + 2.15],
    [stepsX - 0.3, cz + 3.05],
    [stepsX - 0.75, cz + 3.9],
    [stepsX - 1.3, cz + 4.7],
    [stepsX - 1.9, cz + 5.45],
    [stepsX - 2.6, cz + 6.1],
    [stepsX - 3.4, cz + 6.6],
  ];
  root.add(createStonePath(rng, path, 0.82));
  for (const [i, side] of [
    [2, -1],
    [5, -1],
    [7, 1],
  ] as const) {
    const [x, z] = path[i]!;
    place(createGardenLight(), x + side * 0.65, z - side * 0.2);
  }
  place(createMailbox(), stepsX - 3.6, cz + 7.5, 0.45);
  place(createFlowerClump(rng, 5, 0.45, ["tulip", "daisy"]), stepsX - 4.3, cz + 7.4);
  place(createFlowerpot(rng, 0.8, "flowers"), stepsX - 0.9, cz + 6.9, 0.45);
  place(createFlowerpot(rng, 0.6, "fern"), stepsX - 0.35, cz + 7.35, 0.35);
  place(createWateringCan(), stepsX - 1.55, cz + 7.45, 0.35);

  // Flower bed along the camera-facing wall, with a hydrangea at the corner.
  for (const dx of [-1.6, -0.2, 1.2]) {
    place(createFlowerClump(rng, 7, 0.55), cx + dx, southWall + 0.65);
  }
  place(createBush(rng, 0.95, { blooms: true }), frontWall + 0.35, southWall + 0.55, 1.1);
  place(createBush(rng, 1.0), frontWall + 0.3, cz - house.depth / 2 - 0.4, 1.2);
  place(createBirdbath(), cx - 0.9, southWall + 2.4, 0.7);
  place(createRocks(rng, 0.7), cx + 1.2, southWall + 2.9, 0.6);

  // Blossom tree beside the house.
  place(createTree(rng, 1.15, BLOSSOM), cx - 1.0, cz - house.depth / 2 - 2.2, 2.2);

  const top = house.height;
  return {
    root,
    house,
    houseCenter: new Vector3(cx, 0, cz),
    bounds: {
      minX: cx - house.width / 2 - 1,
      maxX: lawnEdge,
      minZ: cz - house.depth / 2 - 1,
      maxZ: cz + 8.2,
    },
    chimneyTop: house.chimneyTop.clone().add(new Vector3(cx, 0, cz)),
    focus: [new Vector3(cx + 0.2, 0, southWall + 0.6), new Vector3(cx + 0.2, top - 1.4, cz)],
    props,
  };
}
