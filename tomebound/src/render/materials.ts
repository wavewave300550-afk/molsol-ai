import * as THREE from 'three';
import { glowTexture } from './textures';

/**
 * Stylized character material: MeshStandardMaterial plus
 *  - a fresnel rim light so silhouettes read clearly in dark dungeons,
 *  - a hit-flash term,
 *  - a noise dissolve with a glowing edge (spawn / death).
 * Every call creates a fresh material with its own uniforms so entities can
 * flash and dissolve independently; the GPU program is shared through
 * customProgramCacheKey, so this costs no extra shader compiles.
 */
export interface StylizedFx {
  uRimColor: { value: THREE.Color };
  uRimPower: { value: number };
  uRimStrength: { value: number };
  uFlash: { value: number };
  uFlashColor: { value: THREE.Color };
  uDissolve: { value: number };
  uDissolveColor: { value: THREE.Color };
}

export type StylizedMaterial = THREE.MeshStandardMaterial & { userData: { fx: StylizedFx } };

export interface StylizedOptions {
  color: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  map?: THREE.Texture | null;
  bumpMap?: THREE.Texture | null;
  bumpScale?: number;
  flatShading?: boolean;
  rim?: THREE.ColorRepresentation;
  rimPower?: number;
  rimStrength?: number;
  side?: THREE.Side;
}

const STYLIZED_VERT_PARS = /* glsl */ `
varying vec3 vFxWorldPos;
`;
const STYLIZED_VERT = /* glsl */ `
vFxWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const STYLIZED_FRAG_PARS = /* glsl */ `
varying vec3 vFxWorldPos;
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uRimStrength;
uniform float uFlash;
uniform vec3 uFlashColor;
uniform float uDissolve;
uniform vec3 uDissolveColor;
float fxHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float fxNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fxHash(i + vec3(0,0,0)), fxHash(i + vec3(1,0,0)), f.x),
                 mix(fxHash(i + vec3(0,1,0)), fxHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fxHash(i + vec3(0,0,1)), fxHash(i + vec3(1,0,1)), f.x),
                 mix(fxHash(i + vec3(0,1,1)), fxHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;
const STYLIZED_FRAG_CLIP = /* glsl */ `
float fxN = 0.0;
if (uDissolve > 0.001) {
  fxN = fxNoise(vFxWorldPos * 3.1) * 0.65 + fxNoise(vFxWorldPos * 7.3) * 0.35;
  if (fxN < uDissolve) discard;
}
`;
const STYLIZED_FRAG_LIGHT = /* glsl */ `
{
  float fxRim = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  outgoingLight += uRimColor * pow(fxRim, uRimPower) * uRimStrength;
  outgoingLight += uFlashColor * uFlash;
  if (uDissolve > 0.001) {
    float fxEdge = 1.0 - smoothstep(0.0, 0.08, fxN - uDissolve);
    outgoingLight += uDissolveColor * fxEdge * 4.0;
  }
}
`;

export function stylizedMaterial(o: StylizedOptions): StylizedMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: o.color,
    roughness: o.roughness ?? 0.7,
    metalness: o.metalness ?? 0.0,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    map: o.map ?? null,
    bumpMap: o.bumpMap ?? null,
    bumpScale: o.bumpScale ?? 1,
    flatShading: o.flatShading ?? false,
    side: o.side ?? THREE.FrontSide,
  }) as StylizedMaterial;
  const fx: StylizedFx = {
    uRimColor: { value: new THREE.Color(o.rim ?? 0x8fa8ff) },
    uRimPower: { value: o.rimPower ?? 2.6 },
    uRimStrength: { value: o.rimStrength ?? 0.55 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uDissolve: { value: 0 },
    uDissolveColor: { value: new THREE.Color(0xff4fd8) },
  };
  mat.userData.fx = fx;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fx);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + STYLIZED_VERT_PARS)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + STYLIZED_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + STYLIZED_FRAG_PARS)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + STYLIZED_FRAG_CLIP)
      .replace('#include <opaque_fragment>', STYLIZED_FRAG_LIGHT + '\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'stylized-v1';
  return mat;
}

/** Collects stylized materials under an object (for flash / dissolve control). */
export function collectStylized(root: THREE.Object3D): StylizedMaterial[] {
  const out = new Set<StylizedMaterial>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    const list = Array.isArray(m) ? m : [m];
    for (const mm of list) if ((mm as StylizedMaterial).userData?.fx) out.add(mm as StylizedMaterial);
  });
  return [...out];
}

export function setFlash(mats: StylizedMaterial[], amount: number, color?: THREE.Color): void {
  for (const m of mats) {
    m.userData.fx.uFlash.value = amount;
    if (color) m.userData.fx.uFlashColor.value.copy(color);
  }
}

export function setDissolve(mats: StylizedMaterial[], amount: number, color?: THREE.Color): void {
  for (const m of mats) {
    m.userData.fx.uDissolve.value = amount;
    if (color) m.userData.fx.uDissolveColor.value.copy(color);
  }
}

/**
 * Unlit, bloom-friendly material. `intensity` above 1 pushes the colour into
 * HDR so it blooms; ordinary lit surfaces stay below the bloom threshold.
 */
export function glowMaterial(color: THREE.ColorRepresentation, intensity = 2, opts: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  const c = new THREE.Color(color).multiplyScalar(intensity);
  return new THREE.MeshBasicMaterial({ color: c, fog: false, ...opts });
}

export function additiveSpriteMaterial(color: THREE.ColorRepresentation, intensity = 1.5, opacity = 1): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({
    map: glowTexture(),
    color: new THREE.Color(color).multiplyScalar(intensity),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity,
    fog: false,
  });
}

export function glowSprite(color: THREE.ColorRepresentation, size: number, intensity = 1.5, opacity = 1): THREE.Sprite {
  const s = new THREE.Sprite(additiveSpriteMaterial(color, intensity, opacity));
  s.scale.setScalar(size);
  s.renderOrder = 5;
  return s;
}

/* ------------------------------------------------------------------------ */
/* Wall see-through: environment pieces between the camera and the player    */
/* are dithered away inside a soft screen-space circle around the player.    */
/* ------------------------------------------------------------------------ */

export const cutoutUniforms = {
  uCutCenter: { value: new THREE.Vector2(0.5, 0.5) },
  uCutRadius: { value: 0.16 },
  uCutDepth: { value: 0 },
  uCutAspect: { value: 1 },
  uCutEnabled: { value: 0 },
};

const CUT_FRAG_PARS = /* glsl */ `
uniform vec2 uCutCenter;
uniform float uCutRadius;
uniform float uCutDepth;
uniform float uCutAspect;
uniform float uCutEnabled;
uniform vec2 uCutResolution;
`;
const CUT_FRAG = /* glsl */ `
if (uCutEnabled > 0.5 && vViewPosition.z < uCutDepth - 0.6) {
  vec2 cutUv = gl_FragCoord.xy / uCutResolution;
  vec2 cutD = (cutUv - uCutCenter) * vec2(uCutAspect, 1.0);
  float cutDist = length(cutD);
  float cutMask = 1.0 - smoothstep(uCutRadius * 0.55, uCutRadius, cutDist);
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (ign < cutMask * 0.92) discard;
}
`;

export const cutoutResolution = { value: new THREE.Vector2(1, 1) };

/** Inject the see-through cutout into an existing standard material. */
export function applyCutout(mat: THREE.MeshStandardMaterial, key = 'cutout'): THREE.MeshStandardMaterial {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, cutoutUniforms, { uCutResolution: cutoutResolution });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + CUT_FRAG_PARS)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + CUT_FRAG);
  };
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => key + (prevKey ? prevKey() : '');
  return mat;
}

/** Dispose every geometry and material under `root`, except shared ones. */
export function disposeObject(root: THREE.Object3D, keep?: Set<unknown>): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !keep?.has(mesh.geometry) && !mesh.geometry.userData?.shared) mesh.geometry.dispose();
    const m = mesh.material;
    if (m) {
      const list = Array.isArray(m) ? m : [m];
      for (const mm of list) if (!keep?.has(mm) && !mm.userData?.shared) mm.dispose();
    }
  });
}

/** Mark a geometry/material as shared so disposeObject leaves it alone. */
export function shared<T extends { userData: Record<string, unknown> }>(x: T): T {
  x.userData.shared = true;
  return x;
}
