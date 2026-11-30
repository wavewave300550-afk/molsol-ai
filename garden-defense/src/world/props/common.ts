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

/** A mesh with a shared toon material and shadows on by default. */
export function part(
  geometry: BufferGeometry,
  color: ColorRepresentation | Material,
  options: MeshOptions = {},
): Mesh {
  const material = typeof color === "object" && "isMaterial" in color ? color : toon(color);
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = options.castShadow ?? true;
  mesh.receiveShadow = options.receiveShadow ?? true;
  return mesh;
}

// Shared unit geometries. Props scale meshes instead of creating new geometry,
// so the whole scene uses only a handful of buffers.
let shared: ReturnType<typeof createShared> | null = null;

function createShared() {
  return {
    sphere: new SphereGeometry(1, 18, 12),
    sphereLow: new SphereGeometry(1, 10, 7),
    cylinder: new CylinderGeometry(1, 1, 1, 14),
    trunk: new CylinderGeometry(0.75, 1, 1, 10),
    cone: new ConeGeometry(1, 1, 14),
    roundedBox: new RoundedBoxGeometry(1, 1, 1, 2, 0.12),
    box: new RoundedBoxGeometry(1, 1, 1, 1, 0.04),
  };
}

export function geo(): ReturnType<typeof createShared> {
  shared ??= createShared();
  return shared;
}
