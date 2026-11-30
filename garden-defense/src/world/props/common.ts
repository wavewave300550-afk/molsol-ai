import {
  type BufferGeometry,
  type ColorRepresentation,
  ConeGeometry,
  CylinderGeometry,
  type Material,
  Mesh,
  SphereGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toon } from "../../render/materials.ts";

export interface MeshOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/**
 * A mesh with a shared cartoon material and shadows on by default. Pass a
 * colour for a solid part, or a material (e.g. a vertex-coloured one).
 */
export function part(
  geometry: BufferGeometry,
  color: ColorRepresentation | Material,
  options: MeshOptions = {},
): Mesh {
  const material = typeof color === "object" && color !== null && "isMaterial" in color ? color : toon(color);
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = options.castShadow ?? true;
  mesh.receiveShadow = options.receiveShadow ?? true;
  return mesh;
}

/** Vertex-coloured cartoon material (for gradient-painted foliage, flowers...). */
export const painted = () => toon(0xffffff, { vertexColors: true });

// Shared unit geometries. Props scale meshes instead of creating new geometry;
// baking copies them into the scenery batch anyway.
let shared: ReturnType<typeof createShared> | null = null;

function createShared() {
  return {
    sphere: new SphereGeometry(1, 18, 12),
    sphereLow: new SphereGeometry(1, 10, 7),
    cylinder: new CylinderGeometry(1, 1, 1, 16),
    cylinderLow: new CylinderGeometry(1, 1, 1, 8),
    trunk: new CylinderGeometry(0.72, 1, 1, 9),
    cone: new ConeGeometry(1, 1, 12),
    /** Unit box with soft edges, for chunky cartoon parts. */
    roundedBox: new RoundedBoxGeometry(1, 1, 1, 2, 0.14),
    /** Unit box with only a hint of rounding, for trim and planks. */
    box: new RoundedBoxGeometry(1, 1, 1, 1, 0.05),
  };
}

export function geo(): ReturnType<typeof createShared> {
  shared ??= createShared();
  return shared;
}

/** Shorthand: a scaled, positioned shared box. */
export function block(
  color: ColorRepresentation,
  size: [number, number, number],
  at: [number, number, number],
  options: MeshOptions & { rounded?: boolean } = {},
): Mesh {
  const mesh = part(options.rounded ? geo().roundedBox : geo().box, color, options);
  mesh.scale.set(...size);
  mesh.position.set(...at);
  return mesh;
}
