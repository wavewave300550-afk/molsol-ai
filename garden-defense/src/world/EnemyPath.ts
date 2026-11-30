import { Color, Group, InstancedMesh, Matrix4, Mesh, Quaternion, ShapeGeometry, Vector3 } from "three";
import type { GroundRect, GridLayout } from "../grid/GridLayout.ts";
import { toon } from "../render/materials.ts";
import { roundedRectShape } from "../render/shapes.ts";
import { PALETTE } from "../theme/palette.ts";
import { fbm, smoothstep } from "../utils/noise.ts";
import type { Random } from "../utils/random.ts";
import { geo } from "./props/common.ts";
import { createSurface } from "./surface.ts";

/** Where an enemy walking a lane appears, steps onto the lawn, and is heading. */
export interface LaneRoute {
  readonly row: number;
  readonly z: number;
  /** Off-field spawn point beyond the road. */
  readonly spawn: Vector3;
  /** Point where the lane meets the lawn's right edge. */
  readonly entry: Vector3;
  /** End of the lane on the house side. */
  readonly goal: Vector3;
}

export interface EnemyPathInfo {
  readonly root: Group;
  /** Rough extents of the road on the ground. */
  readonly road: GroundRect;
  readonly lanes: readonly LaneRoute[];
}

export interface EnemyPathOptions {
  /** Distance from the lawn edge to the near side of the road. */
  offset?: number;
  width?: number;
  length?: number;
}

/**
 * The enemy side: a winding dirt road running along the right of the lawn,
 * with a worn patch leading into each lane. Exposes one route per lane so a
 * future wave system can spawn and steer enemies without knowing the layout.
 */
export function createEnemyPath(layout: GridLayout, rng: Random, options: EnemyPathOptions = {}): EnemyPathInfo {
  const b = layout.bounds;
  const offset = options.offset ?? 1.35;
  const width = options.width ?? 3.8;
  const length = options.length ?? 120;
  const minX = b.maxX + offset;
  const maxX = minX + width;
  const root = new Group();
  root.name = "enemy-path";

  const dirt = new Color(PALETTE.dirt);
  const dark = new Color(PALETTE.dirtDark);
  const color = new Color();
  const roadGeometry = createSurface(8, 160, (u, v) => {
    const z = (v - 0.5) * length;
    const left = minX + (fbm(z * 0.12, 1.7, 11) - 0.5) * 0.7;
    const right = maxX + (fbm(z * 0.12, 8.3, 12) - 0.5) * 0.7;
    const x = left + (right - left) * u;
    const n = fbm(x * 0.6, z * 0.35, 13);
    const edge = 1 - smoothstep(0, 0.22, Math.min(u, 1 - u));
    color.copy(dirt).lerp(dark, Math.min(1, smoothstep(0.45, 0.8, n) * 0.6 + edge * 0.55));
    return { x, z, color };
  });
  const road = new Mesh(roadGeometry, toon(0xffffff, { vertexColors: true }));
  road.name = "road";
  road.position.y = 0.025;
  road.receiveShadow = true;
  root.add(road);

  // Worn patches where each lane meets the road.
  const patchLength = offset + 1.4;
  const patchWidth = layout.tileSize * 0.62;
  const patchGeometry = new ShapeGeometry(roundedRectShape(patchLength, patchWidth, patchWidth / 2), 8);
  patchGeometry.rotateX(-Math.PI / 2);
  const patchMaterial = toon(PALETTE.dirtPatch);
  const lanes: LaneRoute[] = [];
  for (let row = 0; row < layout.rows; row++) {
    const z = layout.laneZ(row);
    const patch = new Mesh(patchGeometry, patchMaterial);
    patch.position.set(b.maxX + patchLength / 2, 0.04, z);
    patch.receiveShadow = true;
    root.add(patch);
    lanes.push({
      row,
      z,
      spawn: new Vector3(maxX + 3, 0, z),
      entry: new Vector3(b.maxX, layout.surfaceY, z),
      goal: new Vector3(b.minX - 1, 0, z),
    });
  }

  // Scattered pebbles on the road.
  const pebbleCount = 70;
  const pebbles = new InstancedMesh(geo().sphereLow, toon(PALETTE.pebble), pebbleCount);
  pebbles.name = "pebbles";
  pebbles.receiveShadow = true;
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  for (let i = 0; i < pebbleCount; i++) {
    const k = rng.range(0.06, 0.14);
    p.set(rng.range(minX + 0.3, maxX - 0.3), 0.03, rng.range(b.minZ - 14, b.maxZ + 10));
    s.set(k * rng.range(1, 1.6), k * 0.5, k);
    q.setFromAxisAngle(new Vector3(0, 1, 0), rng.range(0, Math.PI));
    pebbles.setMatrixAt(i, m.compose(p, q, s));
  }
  root.add(pebbles);

  return {
    root,
    road: { minX, maxX, minZ: -length / 2, maxZ: length / 2 },
    lanes,
  };
}
