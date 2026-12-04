/**
 * Stylised "painted miniature" materials: soft toon banding + a warm rim light, with
 * vertex colours carrying the paint job. Each model gets its own material instances so it
 * can flash on hit and fade on death without affecting others (they share GPU programs).
 */
import * as THREE from 'three';

let gradient: THREE.DataTexture | null = null;
export function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  const steps = [96, 150, 200, 236, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  gradient = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

export interface MiniMaterialUniforms {
  uFlash: { value: THREE.Color };
  uFlashAmt: { value: number };
  uRim: { value: THREE.Color };
  uRimStr: { value: number };
}

/** Painted toon material with rim light + hit flash uniforms. */
export function miniMaterial(opts: { rim?: number; rimStr?: number; transparent?: boolean; opacity?: number } = {}): THREE.MeshToonMaterial & { userData: { u: MiniMaterialUniforms } } {
  const m = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: toonGradient(),
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
  });
  const u: MiniMaterialUniforms = {
    uFlash: { value: new THREE.Color(1, 1, 1) },
    uFlashAmt: { value: 0 },
    uRim: { value: new THREE.Color(opts.rim ?? 0xfff1d6) },
    uRimStr: { value: opts.rimStr ?? 0.38 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uFlash; uniform float uFlashAmt; uniform vec3 uRim; uniform float uRimStr;',
      )
      .replace(
        '#include <opaque_fragment>',
        `float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.6);
        outgoingLight += uRim * rimF * uRimStr;
        outgoingLight = mix(outgoingLight, uFlash, uFlashAmt);
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'mini-toon';
  return m as THREE.MeshToonMaterial & { userData: { u: MiniMaterialUniforms } };
}

/** Unlit emissive paint (eyes, runes, crystals). */
export function glowMaterial(additive = false): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    transparent: additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !additive,
  });
}

/** Shared soft radial texture for particles and glows. */
let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** Soft blob shadow texture used under miniatures and props. */
let blobTex: THREE.Texture | null = null;
export function blobTexture(): THREE.Texture {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.7, 'rgba(0,0,0,0.25)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}
