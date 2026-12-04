/**
 * What a theme builder returns besides the meshes it adds to the Kit: sky, light rig,
 * fog, image-based lighting spec and colour grade.
 */
import type { SkyLightSpec } from '../lighting';
import type { Grade } from '../post';
import type { SkySpec } from './sky';

export interface ThemeOut {
  sky: SkySpec;
  fog: { color: number; near: number; far: number; menuNear?: number; menuFar?: number };
  hemi: { sky: number; ground: number; intensity: number };
  /** key light: colour, intensity and position (it points at the origin) */
  sun: { color: number; intensity: number; pos: [number, number, number] };
  ibl: SkyLightSpec;
  envIntensity: number;
  grade: Partial<Grade>;
  /** at most two local point lights */
  lights?: Array<{ color: number; intensity: number; distance: number; pos: [number, number, number]; decay?: number }>;
  /** half extents of the shadow camera (x, y) */
  shadowExtent?: [number, number];
}

/** Battle-lane keep-out test: true if (x, z) is inside the region props must avoid. */
export function inArena(x: number, z: number, padX = 0, padZ = 0): boolean {
  return Math.abs(x) < 6.2 + padX && Math.abs(z) < 3.8 + padZ;
}

/**
 * Menu-map keep-out: the adventure path spans x ∈ [-9.5, 10] around z ∈ [-2.5, 3]; the
 * map camera looks down from +z, so anything tall in front (z > 3) would hide nodes.
 */
export function inMapLane(x: number, z: number): boolean {
  return (Math.abs(x) < 11.5 && z > -3.6 && z < 9) || (Math.abs(x) < 16 && z > 3.2 && z < 9);
}
