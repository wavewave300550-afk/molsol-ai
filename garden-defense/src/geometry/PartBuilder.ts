import { BufferAttribute, type BufferGeometry, Color, type ColorRepresentation, type Matrix4, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface PartOptions {
  /** Transform baked into the part. */
  matrix?: Matrix4;
  /**
   * Solid colour for the part, or, when the part already carries vertex
   * colours, a tint multiplied into them. Defaults to white / untinted.
   */
  color?: ColorRepresentation;
  /**
   * Wind sway weight per vertex: a constant, or computed from the transformed
   * vertex position. A number multiplies an existing `sway` attribute.
   */
  sway?: number | ((p: Vector3) => number);
}

export interface PartBuilderOptions {
  /** Emit a `sway` attribute (for wind-enabled materials). */
  sway?: boolean;
  /** Extra attributes every part must already carry (e.g. skinIndex/skinWeight). */
  keep?: readonly string[];
}

const _c = new Color();
const _p = new Vector3();

/**
 * Collects coloured parts and merges them into one geometry, so a detailed
 * model made of dozens of pieces still draws in a single call. Every part
 * ends up with position, normal and colour (plus optional sway / skinning
 * attributes) and an index, which keeps the merge valid.
 */
export class PartBuilder {
  private readonly parts: BufferGeometry[] = [];
  private readonly options: PartBuilderOptions;

  constructor(options: PartBuilderOptions = {}) {
    this.options = options;
  }

  get size(): number {
    return this.parts.length;
  }

  add(geometry: BufferGeometry, options: PartOptions = {}): this {
    const g = geometry.clone();
    const keep = new Set(["position", "normal", "color", "sway", ...(this.options.keep ?? [])]);
    for (const name of Object.keys(g.attributes)) if (!keep.has(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (options.matrix) g.applyMatrix4(options.matrix);
    const count = g.attributes.position!.count;

    // Colour: tint existing vertex colours, or fill one solid colour.
    const existing = g.attributes.color as BufferAttribute | undefined;
    const tint = new Color(options.color ?? 0xffffff);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      if (existing) _c.setRGB(existing.getX(i), existing.getY(i), existing.getZ(i));
      else _c.setRGB(1, 1, 1);
      colors[i * 3] = _c.r * tint.r;
      colors[i * 3 + 1] = _c.g * tint.g;
      colors[i * 3 + 2] = _c.b * tint.b;
    }
    g.setAttribute("color", new BufferAttribute(colors, 3));

    if (this.options.sway) {
      const prior = g.attributes.sway as BufferAttribute | undefined;
      const pos = g.attributes.position as BufferAttribute;
      const sway = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        if (typeof options.sway === "function") sway[i] = options.sway(_p.fromBufferAttribute(pos, i));
        else if (typeof options.sway === "number") sway[i] = (prior ? prior.getX(i) : 1) * options.sway;
        else sway[i] = prior ? prior.getX(i) : 0;
      }
      g.setAttribute("sway", new BufferAttribute(sway, 1));
    } else if (g.attributes.sway) {
      g.deleteAttribute("sway");
    }

    if (!g.index) {
      const index = new (count > 65535 ? Uint32Array : Uint16Array)(count);
      for (let i = 0; i < count; i++) index[i] = i;
      g.setIndex(new BufferAttribute(index, 1));
    }
    this.parts.push(g);
    return this;
  }

  build(): BufferGeometry {
    if (this.parts.length === 0) throw new Error("PartBuilder has no parts");
    const merged = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts.length = 0;
    if (!merged) throw new Error("PartBuilder could not merge parts (attribute mismatch)");
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    return merged;
  }
}

/** Gives every vertex of a part the same two-bone skin binding. */
export function withSkin(geometry: BufferGeometry, boneA: number, boneB: number, weightB: number): BufferGeometry {
  const count = geometry.attributes.position!.count;
  const index = new Uint16Array(count * 4);
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    index[i * 4] = boneA;
    index[i * 4 + 1] = boneB;
    weight[i * 4] = 1 - weightB;
    weight[i * 4 + 1] = weightB;
  }
  geometry.setAttribute("skinIndex", new BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(weight, 4));
  return geometry;
}
