import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  type ColorRepresentation,
  IcosahedronGeometry,
  LatheGeometry,
  Vector2,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fbm3 } from "../utils/noise.ts";

export interface BlobOptions {
  /** Icosphere subdivision. 2 is light, 3 is smooth. */
  detail?: number;
  seed?: number;
  /** How far the surface bulges in and out, as a fraction of the radius. */
  roughness?: number;
  /** Size of the bulges: higher means more, smaller lumps. */
  frequency?: number;
  /** Squashes the underside so the blob sits on the ground (0 = round). */
  flatBottom?: number;
}

const blobCache = new Map<string, BufferGeometry>();

/**
 * A soft, lumpy sphere of radius ~1: the building block for tree crowns,
 * bushes and hedges. Shapes are cached by their options, so reuse is free.
 */
export function blobGeometry(options: BlobOptions = {}): BufferGeometry {
  const detail = options.detail ?? 3;
  const seed = options.seed ?? 1;
  const roughness = options.roughness ?? 0.16;
  const frequency = options.frequency ?? 1.6;
  const flatBottom = options.flatBottom ?? 0;
  const key = `${detail}|${seed}|${roughness}|${frequency}|${flatBottom}`;
  const cached = blobCache.get(key);
  if (cached) return cached;

  const base = new IcosahedronGeometry(1, detail);
  base.deleteAttribute("normal");
  base.deleteAttribute("uv");
  const geometry = mergeVertices(base);
  const pos = geometry.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = fbm3(x * frequency + seed * 3.1, y * frequency, z * frequency - seed * 1.7, seed);
    const r = 1 + (n - 0.5) * 2 * roughness;
    let ny = y * r;
    if (flatBottom > 0 && ny < -0.35) ny = -0.35 + (ny + 0.35) * (1 - flatBottom);
    pos.setXYZ(i, x * r, ny, z * r);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  blobCache.set(key, geometry);
  return geometry;
}

/**
 * Returns a copy of `geometry` with a vertical colour gradient baked into a
 * `color` attribute: darker underneath, lighter on top, which reads as soft
 * ambient occlusion and gives foliage volume. `speckle` adds leafy variation.
 */
export function paintGradient(
  geometry: BufferGeometry,
  bottom: ColorRepresentation,
  top: ColorRepresentation,
  options: { speckle?: number; seed?: number; curve?: number } = {},
): BufferGeometry {
  const g = geometry.clone();
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const pos = g.attributes.position as BufferAttribute;
  const lo = new Color(bottom);
  const hi = new Color(top);
  const c = new Color();
  const data = new Float32Array(pos.count * 3);
  const speckle = options.speckle ?? 0;
  const seed = options.seed ?? 0;
  const curve = options.curve ?? 1;
  const span = Math.max(1e-6, box.max.y - box.min.y);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.pow((pos.getY(i) - box.min.y) / span, curve);
    c.copy(lo).lerp(hi, t);
    if (speckle > 0) {
      const n = fbm3(pos.getX(i) * 3.3, pos.getY(i) * 3.3, pos.getZ(i) * 3.3, seed + 5);
      c.offsetHSL(0, 0, (n - 0.5) * speckle);
    }
    data.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

/** Fills a `color` attribute with one colour (copying the geometry). */
export function paintSolid(geometry: BufferGeometry, color: ColorRepresentation): BufferGeometry {
  const g = geometry.clone();
  const c = new Color(color);
  const count = g.attributes.position!.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

/** Revolves a profile of [radius, height] pairs around Y: pots, birdbaths, finials. */
export function lathe(profile: readonly (readonly [number, number])[], segments = 20): LatheGeometry {
  return new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    segments,
  );
}

const rockCache = new Map<number, BufferGeometry>();

/** Faceted low-poly rock, which contrasts nicely with the soft foliage. */
export function rockGeometry(seed: number): BufferGeometry {
  const cached = rockCache.get(seed);
  if (cached) return cached;
  const base = new IcosahedronGeometry(1, 1);
  const pos = base.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = fbm3(x * 1.3 + seed, y * 1.3, z * 1.3 - seed, seed);
    const r = 0.8 + n * 0.45;
    pos.setXYZ(i, x * r, Math.max(-0.25, y * r * 0.72), z * r);
  }
  base.deleteAttribute("uv");
  base.computeVertexNormals(); // non-indexed, so this gives crisp facets
  rockCache.set(seed, base);
  return base;
}
