import { BufferAttribute, Color, Mesh } from "three";
import { cartoon } from "../render/materials.ts";
import { grassTexture } from "../render/textures.ts";
import { PALETTE } from "../theme/palette.ts";
import { fbm, smoothstep } from "../utils/noise.ts";
import { createSurface } from "./surface.ts";

export interface GroundOptions {
  size?: number;
  segments?: number;
  /** X where the tended lawn gives way to the wilder grass outside the gate. */
  wildStartX: number;
  seed?: number;
}

/**
 * The meadow everything stands on: soft light/dark colour blotches in the
 * vertices, fine grass detail from a tiling texture, and a deeper green
 * outside the garden fence.
 */
export function createGround(options: GroundOptions): Mesh {
  const size = options.size ?? 240;
  const segments = options.segments ?? 100;
  const seed = options.seed ?? 3;
  const shade = new Color(PALETTE.meadowShade);
  const light = new Color(PALETTE.meadowLight);
  const wild = new Color(PALETTE.wildGrass);
  const deep = new Color(PALETTE.wildGrassDeep);
  const color = new Color();

  const geometry = createSurface(segments, segments, (u, v) => {
    const x = (u - 0.5) * size;
    const z = (v - 0.5) * size;
    const n = fbm(x * 0.09, z * 0.09, seed);
    color.copy(shade).lerp(light, smoothstep(0.3, 0.72, n));
    const w = smoothstep(options.wildStartX - 0.5, options.wildStartX + 3, x);
    if (w > 0) {
      color.lerp(wild, w * 0.8);
      color.lerp(deep, smoothstep(options.wildStartX + 4, options.wildStartX + 14, x) * (0.35 + n * 0.4));
    }
    return { x, z, color };
  });
  // World-scale UVs so the grass detail texture tiles every few metres.
  const uv = new Float32Array((segments + 1) * (segments + 1) * 2);
  const pos = geometry.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / 3.2;
    uv[i * 2 + 1] = pos.getZ(i) / 3.2;
  }
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));

  const ground = new Mesh(geometry, cartoon({ vertexColors: true, map: grassTexture(), rim: 0 }));
  ground.name = "ground";
  ground.receiveShadow = true;
  return ground;
}
