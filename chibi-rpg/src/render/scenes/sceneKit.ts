import * as THREE from 'three';
import { gradientTexture, merge, outlinedMesh, outlineMaterial, paint, place, sparkleTexture, toonMaterial } from '../materials';

/** Shared environment pieces for the hub and the battle arenas. */

export function addLights(scene: THREE.Scene, opts: { sky?: number; ground?: number; sun?: number; hemi?: number; key?: number } = {}): THREE.DirectionalLight {
  scene.add(new THREE.HemisphereLight(opts.sky ?? 0xeaf4ff, opts.ground ?? 0xffe2ec, opts.hemi ?? 2.1));
  const sun = new THREE.DirectionalLight(opts.sun ?? 0xfff3e2, opts.key ?? 2.3);
  sun.position.set(4, 9, 6);
  scene.add(sun);
  return sun;
}

export const SKY_DAY: Array<[number, string]> = [
  [0, '#9fd3ff'],
  [0.45, '#cfe8ff'],
  [0.75, '#ffe3f1'],
  [1, '#fff3dc'],
];

export const SKY_DUSK: Array<[number, string]> = [
  [0, '#8f7fd6'],
  [0.4, '#c7a8ef'],
  [0.72, '#ffc2dc'],
  [1, '#ffe2c4'],
];

export function skyBackground(stops: Array<[number, string]>): THREE.Texture {
  return gradientTexture(stops);
}

/** Round "lollipop" trees merged into one mesh. */
export function makeTrees(spots: Array<{ x: number; z: number; s?: number; color?: string }>, outline = true): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const palette = ['#bdf0d2', '#ffc8dd', '#c9e9ff', '#ffe0a8'];
  spots.forEach((t, i) => {
    const s = t.s ?? 1;
    const leaf = t.color ?? palette[i % palette.length];
    parts.push(paint(place(new THREE.CylinderGeometry(0.1 * s, 0.14 * s, 0.9 * s, 8), [t.x, 0.45 * s, t.z]), '#c9a27e'));
    parts.push(paint(place(new THREE.SphereGeometry(0.62 * s, 14, 10), [t.x, 1.25 * s, t.z]), leaf));
    parts.push(paint(place(new THREE.SphereGeometry(0.42 * s, 12, 8), [t.x + 0.38 * s, 1.0 * s, t.z + 0.12 * s]), leaf));
    parts.push(paint(place(new THREE.SphereGeometry(0.38 * s, 12, 8), [t.x - 0.36 * s, 1.08 * s, t.z - 0.08 * s]), leaf));
    parts.push(paint(place(new THREE.SphereGeometry(0.12 * s, 8, 6), [t.x - 0.18 * s, 1.62 * s, t.z + 0.32 * s]), '#ffffff'));
  });
  return outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outline ? outlineMaterial(0x7a6390, 0.03) : null);
}

/** Instanced little flowers scattered in a ring. */
export function makeFlowers(count: number, area: { inner: number; outer: number; avoid?: Array<{ x: number; z: number; r: number }> }, seed = 1): THREE.InstancedMesh {
  let a = seed;
  const rnd = () => {
    a = (a * 16807) % 2147483647;
    return (a - 1) / 2147483646;
  };
  const geo = new THREE.IcosahedronGeometry(0.075, 0);
  geo.scale(1, 0.7, 1);
  const mat = toonMaterial({});
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const colors = ['#ffb3d1', '#fff1a8', '#ffffff', '#d9c6ff', '#a8e6ff', '#ffc9a8'].map((c) => new THREE.Color(c));
  const m = new THREE.Matrix4();
  let placed = 0;
  let guard = 0;
  while (placed < count && guard++ < count * 20) {
    const ang = rnd() * Math.PI * 2;
    const r = area.inner + Math.sqrt(rnd()) * (area.outer - area.inner);
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    if (area.avoid?.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < p.r * p.r)) continue;
    const s = 0.7 + rnd() * 0.7;
    m.compose(new THREE.Vector3(x, 0.05 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(placed, m);
    mesh.setColorAt(placed, colors[Math.floor(rnd() * colors.length)]);
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.raycast = () => {};
  return mesh;
}

/** Puffy clouds merged into one mesh. */
export function makeClouds(spots: Array<{ x: number; y: number; z: number; s: number }>): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const c of spots) {
    const tint = c.y < 0 ? '#ffe9f3' : '#ffffff';
    parts.push(paint(place(new THREE.SphereGeometry(0.9 * c.s, 12, 8), [c.x, c.y, c.z], [0, 0, 0], [1.4, 0.75, 1]), tint));
    parts.push(paint(place(new THREE.SphereGeometry(0.7 * c.s, 12, 8), [c.x + 0.95 * c.s, c.y - 0.12 * c.s, c.z + 0.1], [0, 0, 0], [1.3, 0.7, 1]), tint));
    parts.push(paint(place(new THREE.SphereGeometry(0.65 * c.s, 12, 8), [c.x - 0.95 * c.s, c.y - 0.15 * c.s, c.z], [0, 0, 0], [1.3, 0.7, 1]), tint));
    parts.push(paint(place(new THREE.SphereGeometry(0.55 * c.s, 10, 8), [c.x + 0.3 * c.s, c.y + 0.45 * c.s, c.z], [0, 0, 0], [1.2, 0.8, 1]), '#ffffff'));
  }
  const mesh = new THREE.Mesh(merge(parts), toonMaterial({ vertexColors: true }));
  mesh.raycast = () => {};
  return mesh;
}

/** Floating sparkles (one draw call). */
export class Sparkles {
  readonly points: THREE.Points;
  private base: Float32Array;
  private speed: Float32Array;

  constructor(count: number, box: { x: number; y: [number, number]; z: number; cx?: number; cz?: number }, color = 0xfff3b0, size = 0.22) {
    const pos = new Float32Array(count * 3);
    this.base = new Float32Array(count * 3);
    this.speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.base[i * 3] = (box.cx ?? 0) + (Math.random() - 0.5) * box.x;
      this.base[i * 3 + 1] = box.y[0] + Math.random() * (box.y[1] - box.y[0]);
      this.base[i * 3 + 2] = (box.cz ?? 0) + (Math.random() - 0.5) * box.z;
      this.speed[i] = 0.15 + Math.random() * 0.3;
    }
    pos.set(this.base);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: sparkleTexture(),
      color,
      size,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.raycast = () => {};
    this.box = box;
  }

  private box: { y: [number, number] };

  update(time: number): void {
    const attr = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const span = this.box.y[1] - this.box.y[0];
    for (let i = 0; i < this.speed.length; i++) {
      const y = this.base[i * 3 + 1] + time * this.speed[i];
      arr[i * 3] = this.base[i * 3] + Math.sin(time * 0.8 + i) * 0.15;
      arr[i * 3 + 1] = this.box.y[0] + (((y - this.box.y[0]) % span) + span) % span;
      arr[i * 3 + 2] = this.base[i * 3 + 2] + Math.cos(time * 0.7 + i * 1.7) * 0.15;
    }
    attr.needsUpdate = true;
  }
}

/** Small floating islands for the horizon. */
export function makeFarIslands(spots: Array<{ x: number; y: number; z: number; s: number }>): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const p of spots) {
    parts.push(paint(place(new THREE.CylinderGeometry(1 * p.s, 0.9 * p.s, 0.3 * p.s, 14), [p.x, p.y, p.z]), '#c4f2e1'));
    parts.push(paint(place(new THREE.ConeGeometry(0.9 * p.s, 1.3 * p.s, 14), [p.x, p.y - 0.8 * p.s, p.z], [Math.PI, 0, 0]), '#f3d7c0'));
    parts.push(paint(place(new THREE.SphereGeometry(0.35 * p.s, 10, 8), [p.x + 0.2 * p.s, p.y + 0.4 * p.s, p.z]), '#ffc8dd'));
  }
  const mesh = new THREE.Mesh(merge(parts), toonMaterial({ vertexColors: true }));
  mesh.raycast = () => {};
  return mesh;
}

/**
 * Shift the rendered image vertically so a point at the screen centre ends up
 * at NDC y = `ndcY` (positive = higher on screen). Keeps raycasting correct.
 */
export function setScreenShift(camera: THREE.PerspectiveCamera, width: number, height: number, ndcY: number): void {
  camera.setViewOffset(width, height, 0, (ndcY * height) / 2, width, height);
}
