import {
  type ColorRepresentation,
  Color,
  DataTexture,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
} from "three";

let gradientMap: DataTexture | null = null;

/**
 * Three-step light ramp for the cel-shaded look. Lit faces stay full colour,
 * the shadow side keeps most of its saturation so nothing turns muddy.
 */
export function toonGradient(): DataTexture {
  if (gradientMap) return gradientMap;
  const steps = new Uint8Array([130, 205, 255]);
  gradientMap = new DataTexture(steps, steps.length, 1, RedFormat);
  gradientMap.minFilter = NearestFilter;
  gradientMap.magFilter = NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

export interface ToonOptions {
  vertexColors?: boolean;
  transparent?: boolean;
  opacity?: number;
}

const cache = new Map<string, MeshToonMaterial>();

/**
 * Shared cartoon material for a colour. Props reuse the same instance per
 * colour, which keeps the number of materials (and state changes) small.
 * Clone the result if you need to animate it per object.
 */
export function toon(color: ColorRepresentation, options: ToonOptions = {}): MeshToonMaterial {
  const hex = new Color(color).getHexString();
  const key = `${hex}|${options.vertexColors ? 1 : 0}|${options.transparent ? options.opacity ?? 1 : 1}`;
  let material = cache.get(key);
  if (!material) {
    material = new MeshToonMaterial({
      color,
      gradientMap: toonGradient(),
      vertexColors: options.vertexColors ?? false,
      transparent: options.transparent ?? false,
      opacity: options.opacity ?? 1,
    });
    cache.set(key, material);
  }
  return material;
}

/** A fresh, unshared toon material (for per-object colour animation). */
export function uniqueToon(color: ColorRepresentation): MeshToonMaterial {
  return new MeshToonMaterial({ color, gradientMap: toonGradient() });
}

export function disposeSharedMaterials(): void {
  for (const material of cache.values()) material.dispose();
  cache.clear();
  gradientMap?.dispose();
  gradientMap = null;
}
