import { BufferAttribute, type BufferGeometry, BufferGeometry as Geometry, Color, type ColorRepresentation, type Matrix4, Matrix3, Vector3 } from "three";

/** One morph-target position and normal for a vertex. */
export interface MorphVertex {
  readonly position: Vector3;
  readonly normal: Vector3;
}

const _p = new Vector3();
const _n = new Vector3();
const _c = new Color();
const _normalMatrix = new Matrix3();

/**
 * Builds a single indexed geometry vertex by vertex, with colour, a per-vertex
 * `glow` value (for `glowingCartoon`) and any number of absolute morph
 * targets. Parts added whole (spheres, tubes) copy their base shape into every
 * morph target, so only the vertices that should move need explicit targets.
 */
export class Mesher {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly glows: number[] = [];
  private readonly morphPositions: number[][];
  private readonly morphNormals: number[][];
  private readonly indices: number[] = [];
  readonly morphCount: number;

  constructor(morphCount = 0) {
    this.morphCount = morphCount;
    this.morphPositions = Array.from({ length: morphCount }, () => []);
    this.morphNormals = Array.from({ length: morphCount }, () => []);
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  /** Adds a vertex and returns its index. Missing morph targets copy the base position. */
  vertex(position: Vector3, normal: Vector3, color: Color, glow: number, morphs?: readonly MorphVertex[]): number {
    this.positions.push(position.x, position.y, position.z);
    this.normals.push(normal.x, normal.y, normal.z);
    this.colors.push(color.r, color.g, color.b);
    this.glows.push(glow);
    for (let m = 0; m < this.morphCount; m++) {
      const target = morphs?.[m];
      const p = target?.position ?? position;
      const n = target?.normal ?? normal;
      this.morphPositions[m]!.push(p.x, p.y, p.z);
      this.morphNormals[m]!.push(n.x, n.y, n.z);
    }
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): this {
    this.indices.push(a, b, c);
    return this;
  }

  /**
   * Adds a whole geometry: its own vertex colours (tinted by `color`) or a
   * solid colour, with a constant or computed glow. Morph targets get the
   * base shape.
   */
  add(
    geometry: BufferGeometry,
    options: { matrix?: Matrix4; color?: ColorRepresentation; glow?: number | ((p: Vector3) => number) } = {},
  ): this {
    const pos = geometry.attributes.position!;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const nor = geometry.attributes.normal!;
    const col = geometry.attributes.color;
    const tint = new Color(options.color ?? 0xffffff);
    if (options.matrix) _normalMatrix.getNormalMatrix(options.matrix);
    const base = this.vertexCount;
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i);
      _n.fromBufferAttribute(nor, i);
      if (options.matrix) {
        _p.applyMatrix4(options.matrix);
        _n.applyMatrix3(_normalMatrix).normalize();
      }
      if (col) _c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
      else _c.setRGB(1, 1, 1);
      _c.multiply(tint);
      const glow = typeof options.glow === "function" ? options.glow(_p) : (options.glow ?? 0);
      this.vertex(_p, _n, _c, glow);
    }
    if (geometry.index) {
      for (let i = 0; i < geometry.index.count; i++) this.indices.push(base + geometry.index.getX(i));
    } else {
      for (let i = 0; i < pos.count; i++) this.indices.push(base + i);
    }
    return this;
  }

  build(): BufferGeometry {
    const g = new Geometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normals), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.colors), 3));
    g.setAttribute("glow", new BufferAttribute(new Float32Array(this.glows), 1));
    if (this.morphCount > 0) {
      g.morphAttributes.position = this.morphPositions.map((a) => new BufferAttribute(new Float32Array(a), 3));
      g.morphAttributes.normal = this.morphNormals.map((a) => new BufferAttribute(new Float32Array(a), 3));
    }
    const count = this.vertexCount;
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    // Morphs (open petals) reach beyond the closed shape; pad the bounds so culling never clips them.
    if (this.morphCount > 0 && g.boundingSphere) g.boundingSphere.radius *= 1.6;
    return g;
  }
}

/** Adds a constant `glow` attribute to a geometry (in place) and returns it. */
export function withGlow(geometry: BufferGeometry, glow: number): BufferGeometry {
  geometry.setAttribute("glow", new BufferAttribute(new Float32Array(geometry.attributes.position!.count).fill(glow), 1));
  return geometry;
}
