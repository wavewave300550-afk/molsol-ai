import { Dimension, Vector3 } from "@minecraft/server";

/**
 * Finds the walkable surface height at (x, z) near `from.y` by casting a ray
 * downward. Returns undefined over voids/unloaded chunks. Terrain is only ever
 * read, never modified.
 */
export function groundY(dim: Dimension, from: Vector3, up = 2.5, depth = 8): number | undefined {
  try {
    const start = { x: from.x, y: from.y + up, z: from.z };
    const hit = dim.getBlockFromRay(start, { x: 0, y: -1, z: 0 }, {
      maxDistance: up + depth,
      includeLiquidBlocks: true,
      includePassableBlocks: false,
    });
    if (!hit) return undefined;
    return hit.block.location.y + hit.faceLocation.y;
  } catch {
    return undefined;
  }
}

/** Surface point under (x, z); falls back to the given y when no ground is found. */
export function groundAt(dim: Dimension, p: Vector3, up = 2.5, depth = 8): Vector3 {
  const y = groundY(dim, p, up, depth);
  return { x: p.x, y: y ?? p.y, z: p.z };
}

/** True when a solid block blocks the straight segment from a to b. */
export function blockedBetween(dim: Dimension, a: Vector3, b: Vector3): Vector3 | undefined {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const len = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
  if (len < 1e-4) return undefined;
  try {
    const hit = dim.getBlockFromRay(a, { x: d.x / len, y: d.y / len, z: d.z / len }, {
      maxDistance: len,
      includeLiquidBlocks: false,
      includePassableBlocks: false,
    });
    if (!hit) return undefined;
    const l = hit.block.location;
    return { x: l.x + hit.faceLocation.x, y: l.y + hit.faceLocation.y, z: l.z + hit.faceLocation.z };
  } catch {
    return undefined;
  }
}
