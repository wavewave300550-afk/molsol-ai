import { BufferAttribute, BufferGeometry, type Color } from "three";

export interface SurfaceSample {
  x: number;
  z: number;
  color: Color;
}

/**
 * Builds a flat, upward-facing grid mesh whose vertices are placed and
 * coloured by `sample(u, v)`. Used for the meadow and the dirt road, where
 * soft vertex-colour variation replaces textures.
 */
export function createSurface(
  segmentsU: number,
  segmentsV: number,
  sample: (u: number, v: number) => SurfaceSample,
): BufferGeometry {
  const cols = segmentsU + 1;
  const rows = segmentsV + 1;
  const positions = new Float32Array(cols * rows * 3);
  const normals = new Float32Array(cols * rows * 3);
  const colors = new Float32Array(cols * rows * 3);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = (j * cols + i) * 3;
      const s = sample(i / segmentsU, j / segmentsV);
      positions[k] = s.x;
      positions[k + 1] = 0;
      positions[k + 2] = s.z;
      normals[k + 1] = 1;
      colors[k] = s.color.r;
      colors[k + 1] = s.color.g;
      colors[k + 2] = s.color.b;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < segmentsV; j++) {
    for (let i = 0; i < segmentsU; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Counter-clockwise when seen from above (+Y), so the faces point up.
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}
