import {
  type ColorRepresentation,
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  MeshToonMaterial,
  RedFormat,
  type Texture,
} from "three";
import { windUniforms } from "./wind.ts";

let gradientMap: DataTexture | null = null;

/**
 * Light ramp for the cartoon shading. Four steps with linear filtering give a
 * soft "painted" falloff: lit faces stay full colour, the shadow side keeps
 * its saturation, and there are no harsh bands on round shapes.
 */
export function toonGradient(): DataTexture {
  if (gradientMap) return gradientMap;
  const steps = new Uint8Array([118, 168, 228, 255]);
  gradientMap = new DataTexture(steps, steps.length, 1, RedFormat);
  gradientMap.minFilter = LinearFilter;
  gradientMap.magFilter = LinearFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

/**
 * How a material moves in the wind:
 * - `none`: static;
 * - `attribute`: per-vertex `sway` amplitude (merged static scenery);
 * - `instanced`: sways by height above the instance origin (grass, flowers).
 */
export type WindMode = "none" | "attribute" | "instanced";

export interface CartoonOptions {
  color?: ColorRepresentation;
  map?: Texture | null;
  vertexColors?: boolean;
  wind?: WindMode;
  /** For `instanced` wind: sway per world unit of height. */
  windAmp?: number;
  /** Strength of the soft sky-coloured rim light on silhouettes. */
  rim?: number;
  transparent?: boolean;
  opacity?: number;
  doubleSided?: boolean;
}

const RIM_COLOR = new Color(0xfff4d6);

const VERTEX_HEADER = /* glsl */ `
uniform float uWindTime;
uniform float uWindStrength;
uniform float uWindAmp;
#ifdef WIND_ATTR
attribute float sway;
#endif
`;

const VERTEX_WIND = /* glsl */ `
#if defined(WIND_ATTR) || defined(WIND_INSTANCED)
{
  #ifdef WIND_ATTR
    float swayW = sway;
    vec3 wpos = (modelMatrix * vec4(position, 1.0)).xyz;
  #else
    float swayW = max(position.y, 0.0) * uWindAmp;
    #ifdef USE_INSTANCING
      vec3 wpos = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #else
      vec3 wpos = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #endif
  #endif
  float ph = uWindTime * 1.45 + wpos.x * 0.23 + wpos.z * 0.19;
  float gust = 0.7 + 0.3 * sin(uWindTime * 0.41 + wpos.x * 0.06 - wpos.z * 0.04);
  transformed.x += sin(ph) * swayW * uWindStrength * gust;
  transformed.z += sin(ph * 0.71 + 1.7) * swayW * 0.55 * uWindStrength * gust;
}
#endif
`;

const FRAGMENT_HEADER = /* glsl */ `
uniform vec3 uRimColor;
uniform float uRimStrength;
`;

const FRAGMENT_RIM = /* glsl */ `
{
  float rimF = 1.0 - saturate(dot(normalize(normal), normalize(vViewPosition)));
  outgoingLight += uRimColor * pow(rimF, 3.0) * uRimStrength;
}
`;

/**
 * The game's one surface shader: three.js toon shading plus a soft rim light
 * and optional GPU wind sway. Every prop goes through here so the whole scene
 * shares a look (and only a handful of shader programs).
 */
export function cartoon(options: CartoonOptions = {}): MeshToonMaterial {
  const wind = options.wind ?? "none";
  const rim = options.rim ?? 0.32;
  const material = new MeshToonMaterial({
    color: options.color ?? 0xffffff,
    map: options.map ?? null,
    vertexColors: options.vertexColors ?? false,
    gradientMap: toonGradient(),
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.doubleSided ? DoubleSide : FrontSide,
  });
  material.defines = {
    ...(wind === "attribute" ? { WIND_ATTR: "" } : {}),
    ...(wind === "instanced" ? { WIND_INSTANCED: "" } : {}),
  };
  const windAmp = { value: options.windAmp ?? 0 };
  const rimStrength = { value: rim };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uWindAmp = windAmp;
    shader.uniforms.uRimColor = { value: RIM_COLOR };
    shader.uniforms.uRimStrength = rimStrength;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_HEADER}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX_WIND}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_HEADER}`)
      .replace("#include <opaque_fragment>", `${FRAGMENT_RIM}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `cartoon-v1|${wind}`;
  return material;
}

/**
 * A cartoon material that glows from within, per vertex: `emissive ×
 * emissiveIntensity` (the colour and strength of the light inside) is
 * multiplied by a `glow` vertex attribute (0 = opaque, 1 = thin paper, >1 =
 * the light source itself). Veins and thick parts get a low glow, so they
 * stay dark against the light, like a lantern held up to the sun. The light
 * deliberately ignores the vertex colour: orange paper lit from inside reads
 * as a brighter, more golden orange, not a pale over-exposed one. Geometry
 * drawn with it must carry `color` and `glow` attributes.
 */
export function glowingCartoon(options: Omit<CartoonOptions, "vertexColors"> = {}): GlowingCartoonMaterial {
  const material = cartoon({ ...options, vertexColors: true });
  const glowUniforms = { dim: { value: 0 } };
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    shader.uniforms.uGlowDim = glowUniforms.dim;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGlow;\nuniform float uGlowDim;")
      // The more light shines through a part, the less its reflected colour shows.
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - uGlowDim * clamp(vGlow, 0.0, 1.0);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow;");
  };
  material.customProgramCacheKey = () => `cartoon-v1|${options.wind ?? "none"}|glow-v2`;
  return Object.assign(material, { glowUniforms });
}

/** A `glowingCartoon` material. `glowUniforms.dim` (0–1) fades the paper's own colour as its light grows. */
export type GlowingCartoonMaterial = MeshToonMaterial & { readonly glowUniforms: { readonly dim: { value: number } } };

const cache = new Map<string, MeshToonMaterial>();

/**
 * Shared cartoon material for a colour. Props reuse one instance per colour;
 * at build time static props are merged anyway, so this mostly matters for
 * things that stay separate.
 */
export function toon(color: ColorRepresentation, options: Omit<CartoonOptions, "color" | "map"> = {}): MeshToonMaterial {
  const hex = new Color(color).getHexString();
  const key = `${hex}|${options.vertexColors ? 1 : 0}|${options.wind ?? "none"}|${options.windAmp ?? 0}|${options.transparent ? options.opacity ?? 1 : 1}|${options.doubleSided ? 1 : 0}|${options.rim ?? "d"}`;
  let material = cache.get(key);
  if (!material) {
    material = cartoon({ ...options, color });
    cache.set(key, material);
  }
  return material;
}

export function disposeSharedMaterials(): void {
  for (const material of cache.values()) material.dispose();
  cache.clear();
  gradientMap?.dispose();
  gradientMap = null;
}
