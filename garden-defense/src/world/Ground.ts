import { Color, Mesh } from "three";
import { toon } from "../render/materials.ts";
import { PALETTE } from "../theme/palette.ts";
import { fbm, smoothstep } from "../utils/noise.ts";
import { createSurface } from "./surface.ts";

export interface GroundOptions {
  size?: number;
  segments?: number;
  /** X where the tame lawn starts fading into the wilder enemy-side grass. */
  wildStartX: number;
  seed?: number;
}

/**
 * The meadow everything stands on: one large vertex-coloured plane with soft
 * light/dark blotches. East of `wildStartX` it shifts to a deeper green so the
 * enemy side feels a little wilder than the home side.
 */
export function createGround(options: GroundOptions): Mesh {
  const size = options.size ?? 240;
  const segments = options.segments ?? 160;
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
    const w = smoothstep(options.wildStartX, options.wildStartX + 5, x);
    if (w > 0) {
      color.lerp(wild, w * 0.85);
      color.lerp(deep, smoothstep(options.wildStartX + 5, options.wildStartX + 14, x) * (0.4 + n * 0.4));
    }
    return { x, z, color };
  });

  const ground = new Mesh(geometry, toon(0xffffff, { vertexColors: true }));
  ground.name = "ground";
  ground.receiveShadow = true;
  return ground;
}
