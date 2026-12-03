import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Shared look: 3-step toon ramp, vertex-coloured parts, inverted-hull outline. */

let gradientMap: THREE.DataTexture | null = null;

export function toonRamp(): THREE.DataTexture {
  if (gradientMap) return gradientMap;
  const steps = new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]);
  gradientMap = new THREE.DataTexture(steps, 3, 1, THREE.RGBAFormat);
  gradientMap.minFilter = THREE.NearestFilter;
  gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

export function toonMaterial(opts: { color?: THREE.ColorRepresentation; vertexColors?: boolean; transparent?: boolean; opacity?: number } = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: opts.vertexColors ?? false,
    gradientMap: toonRamp(),
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

/** Adds a constant vertex colour so geometries can be merged into one draw call. */
export function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const count = g.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  return g;
}

/** Positions / rotates / scales a geometry in place (helper for building models). */
export function place(
  geo: THREE.BufferGeometry,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
  geo.applyMatrix4(m);
  return geo;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
    }
    return g;
  });
  const merged = mergeGeometries(prepared, false);
  if (!merged) throw new Error('mergeGeometries failed');
  for (const p of prepared) p.dispose();
  return merged;
}

const outlineVertex = /* glsl */ `
  uniform float thickness;
  void main() {
    vec3 p = position + normalize(normal) * thickness;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const outlineFragment = /* glsl */ `
  uniform vec3 color;
  void main() { gl_FragColor = vec4(color, 1.0); }
`;

const outlineCache = new Map<string, THREE.ShaderMaterial>();

export function outlineMaterial(color: THREE.ColorRepresentation = 0x6b4f7a, thickness = 0.018): THREE.ShaderMaterial {
  const key = `${new THREE.Color(color).getHexString()}:${thickness}`;
  let m = outlineCache.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(color) }, thickness: { value: thickness } },
      vertexShader: outlineVertex,
      fragmentShader: outlineFragment,
      side: THREE.BackSide,
    });
    outlineCache.set(key, m);
  }
  return m;
}

/** Mesh + its outline hull as a child (hull tagged for the quality toggle). */
export function outlinedMesh(geo: THREE.BufferGeometry, mat: THREE.Material, outline: THREE.ShaderMaterial | null): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  if (outline) {
    const hull = new THREE.Mesh(geo, outline);
    hull.userData.outline = true;
    hull.raycast = () => {};
    mesh.add(hull);
  }
  return mesh;
}

/** Soft round shadow texture used under units and props. */
let shadowTex: THREE.CanvasTexture | null = null;
export function blobShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(90,60,120,0.45)');
  grad.addColorStop(0.6, 'rgba(90,60,120,0.22)');
  grad.addColorStop(1, 'rgba(90,60,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}

export function blobShadow(radius: number): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  m.renderOrder = 1;
  m.raycast = () => {};
  return m;
}

/** Vertical gradient used as a sky background. */
export function gradientTexture(stops: Array<[number, string]>, height = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = height;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, height);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft 4-point sparkle texture for particles. */
let sparkleTex: THREE.CanvasTexture | null = null;
export function sparkleTexture(): THREE.CanvasTexture {
  if (sparkleTex) return sparkleTex;
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, s, s);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  const cx = s / 2;
  const r = s / 2 - 2;
  const w = 4;
  g.moveTo(cx, cx - r);
  g.quadraticCurveTo(cx + w, cx - w, cx + r, cx);
  g.quadraticCurveTo(cx + w, cx + w, cx, cx + r);
  g.quadraticCurveTo(cx - w, cx + w, cx - r, cx);
  g.quadraticCurveTo(cx - w, cx - w, cx, cx - r);
  g.fill();
  sparkleTex = new THREE.CanvasTexture(c);
  sparkleTex.colorSpace = THREE.SRGBColorSpace;
  return sparkleTex;
}

export function setOutlinesVisible(root: THREE.Object3D, visible: boolean): void {
  root.traverse((o) => {
    if (o.userData.outline) o.visible = visible;
  });
}
