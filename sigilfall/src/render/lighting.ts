/**
 * Shared lighting helpers.
 *
 * - The Stage registers its renderer here so scene builders can bake image-based
 *   lighting without plumbing the renderer everywhere.
 * - bakeSkyEnvironment() turns a simple sky description into a prefiltered (PMREM)
 *   environment map. Assign it to `scene.environment` so every MeshStandard/Physical
 *   material picks up soft ambient light and reflections.
 */
import * as THREE from 'three';

let shared: THREE.WebGLRenderer | null = null;
let pmrem: THREE.PMREMGenerator | null = null;

export function setSharedRenderer(r: THREE.WebGLRenderer): void {
  shared = r;
}

export function getSharedRenderer(): THREE.WebGLRenderer | null {
  return shared;
}

export interface SkyLightSpec {
  /** zenith, horizon, ground colours (linear-ish hex values as used for the sky dome) */
  top: number;
  horizon: number;
  bottom: number;
  /** direction towards the sun / key light, and its colour and strength (HDR multiplier) */
  sunDir?: [number, number, number];
  sun?: number;
  sunStrength?: number;
  /** extra coloured light blobs (e.g. lava glow, rift light) */
  blobs?: Array<{ dir: [number, number, number]; color: number; strength: number; size?: number }>;
  /** overall brightness multiplier */
  intensity?: number;
}

const cache = new Map<string, THREE.Texture>();

/**
 * Bake a PMREM environment from a procedural sky. Cached per spec. Returns null when no
 * renderer is registered (e.g. unit tests), in which case callers should skip IBL.
 */
export function bakeSkyEnvironment(spec: SkyLightSpec): THREE.Texture | null {
  if (!shared) return null;
  const key = JSON.stringify(spec);
  const hit = cache.get(key);
  if (hit) return hit;
  if (!pmrem) pmrem = new THREE.PMREMGenerator(shared);
  const scene = new THREE.Scene();
  const k = spec.intensity ?? 1;
  const sunDir = new THREE.Vector3(...(spec.sunDir ?? [-0.4, 0.8, 0.45])).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      cTop: { value: new THREE.Color(spec.top).multiplyScalar(k) },
      cMid: { value: new THREE.Color(spec.horizon).multiplyScalar(k) },
      cBot: { value: new THREE.Color(spec.bottom).multiplyScalar(k * 0.8) },
      sunDir: { value: sunDir },
      sunCol: { value: new THREE.Color(spec.sun ?? 0xfff2dc).multiplyScalar((spec.sunStrength ?? 6) * k) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 cTop, cMid, cBot, sunCol, sunDir; varying vec3 vP;
      void main(){
        float h = vP.y;
        vec3 col = h > 0.0 ? mix(cMid, cTop, pow(h, 0.6)) : mix(cMid, cBot, pow(-h, 0.45));
        float s = max(dot(normalize(vP), sunDir), 0.0);
        col += sunCol * (pow(s, 64.0) + pow(s, 6.0) * 0.08);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
  for (const b of spec.blobs ?? []) {
    const d = new THREE.Vector3(...b.dir).normalize().multiplyScalar(8);
    const m = new THREE.Mesh(new THREE.SphereGeometry(b.size ?? 1.6, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(b.color).multiplyScalar(b.strength * k) }));
    m.position.copy(d);
    scene.add(m);
  }
  const rt = pmrem.fromScene(scene, 0.035);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  });
  cache.set(key, rt.texture);
  return rt.texture;
}
