import { BufferAttribute, BufferGeometry, Color, type Curve, Vector3 } from "three";

export interface RibbonOptions {
  width: number | ((t: number) => number);
  /** Samples along the curve. */
  segments?: number;
  /** Samples across the width. */
  across?: number;
  /** Colour at (t along, s across in 0..1, world x, world z). */
  color: (t: number, s: number, x: number, z: number, out: Color) => Color;
  /** Optional sideways wobble of each edge, in world units. */
  wobble?: (t: number, edge: -1 | 1) => number;
}

/**
 * A flat, upward-facing strip that follows a curve on the ground (roads,
 * worn trails). Vertex colours give dirt texture without an image.
 */
export function ribbonGeometry(curve: Curve<Vector3>, options: RibbonOptions): BufferGeometry {
  const segments = options.segments ?? 60;
  const across = options.across ?? 6;
  const cols = across + 1;
  const rows = segments + 1;
  const positions = new Float32Array(cols * rows * 3);
  const normals = new Float32Array(cols * rows * 3);
  const colors = new Float32Array(cols * rows * 3);
  const p = new Vector3();
  const tangent = new Vector3();
  const c = new Color();
  for (let j = 0; j < rows; j++) {
    const t = j / segments;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tangent);
    const nx = -tangent.z;
    const nz = tangent.x;
    const len = Math.hypot(nx, nz) || 1;
    const w = typeof options.width === "function" ? options.width(t) : options.width;
    const left = -w / 2 - (options.wobble?.(t, -1) ?? 0);
    const right = w / 2 + (options.wobble?.(t, 1) ?? 0);
    for (let i = 0; i < cols; i++) {
      const s = i / across;
      const off = left + (right - left) * s;
      const x = p.x + (nx / len) * off;
      const z = p.z + (nz / len) * off;
      const k = (j * cols + i) * 3;
      positions[k] = x;
      positions[k + 1] = 0;
      positions[k + 2] = z;
      normals[k + 1] = 1;
      options.color(t, s, x, z, c);
      colors[k] = c.r;
      colors[k + 1] = c.g;
      colors[k + 2] = c.b;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      index.push(a, b, d, b, e, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setIndex(index);
  // Winding depends on curve direction; make sure every face points up.
  fixWindingUp(geometry);
  geometry.computeBoundingSphere();
  return geometry;
}

function fixWindingUp(geometry: BufferGeometry): void {
  const index = geometry.index!;
  const pos = geometry.attributes.position as BufferAttribute;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(pos, index.getX(i));
    b.fromBufferAttribute(pos, index.getX(i + 1));
    c.fromBufferAttribute(pos, index.getX(i + 2));
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (ny < 0) {
      const tmp = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, tmp);
    }
  }
}
