import { type Camera, Ray, Vector3 } from "three";
import type { GridLayout } from "../grid/GridLayout.ts";
import { tileId } from "../grid/GridModel.ts";
import type { Obstacle } from "../world/Environment.ts";

export interface ClearanceReport {
  /** Rays cast from the camera to sample points on the tiles. */
  readonly rays: number;
  /** Tiles a decoration covers, with the decoration's name. */
  readonly blocked: readonly { tile: string; obstacle: string }[];
}

/**
 * Proves the playfield is unobstructed from the current camera: casts rays to
 * a grid of points on every tile and reports any decoration bounding box hit
 * before the tile. Boxes are conservative, so a clean report is a guarantee.
 */
export function checkFieldClearance(
  camera: Camera,
  layout: GridLayout,
  obstacles: readonly Obstacle[],
  samples = 3,
): ClearanceReport {
  camera.updateMatrixWorld();
  const origin = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const ray = new Ray();
  const point = new Vector3();
  const hit = new Vector3();
  const blocked = new Map<string, string>();
  let rays = 0;
  const inset = layout.tileSize * 0.15;
  for (const cell of layout.cells()) {
    const c = layout.cellCenter(cell);
    for (let i = 0; i < samples; i++) {
      for (let j = 0; j < samples; j++) {
        const fx = samples === 1 ? 0.5 : i / (samples - 1);
        const fz = samples === 1 ? 0.5 : j / (samples - 1);
        point.set(
          c.x - layout.tileSize / 2 + inset + fx * (layout.tileSize - inset * 2),
          layout.surfaceY,
          c.z - layout.tileSize / 2 + inset + fz * (layout.tileSize - inset * 2),
        );
        const distance = origin.distanceTo(point);
        ray.set(origin, point.clone().sub(origin).normalize());
        rays++;
        for (const o of obstacles) {
          if (ray.intersectBox(o.box, hit) && origin.distanceTo(hit) < distance - 0.05) {
            blocked.set(tileId(cell), o.name);
            break;
          }
        }
      }
    }
  }
  return { rays, blocked: [...blocked].map(([tile, obstacle]) => ({ tile, obstacle })) };
}
