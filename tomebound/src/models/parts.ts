import * as THREE from 'three';
import { glowMaterial, stylizedMaterial, type StylizedOptions } from '../render/materials';

/** Small helpers for assembling stylized characters out of primitives. */

export function mesh(geom: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], opts: { pos?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] | number; shadow?: boolean } = {}): THREE.Mesh {
  const m = new THREE.Mesh(geom, mat);
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale !== undefined) {
    if (typeof opts.scale === 'number') m.scale.setScalar(opts.scale);
    else m.scale.set(...opts.scale);
  }
  const s = opts.shadow ?? true;
  m.castShadow = s;
  m.receiveShadow = false;
  return m;
}

export function group(...children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  for (const c of children) g.add(c);
  return g;
}

export function mat(o: StylizedOptions): THREE.MeshStandardMaterial {
  return stylizedMaterial(o);
}

export function glow(color: THREE.ColorRepresentation, intensity = 3): THREE.MeshBasicMaterial {
  return glowMaterial(color, intensity);
}

/** Lathe from a list of [radius, y] points (revolved around Y). */
export function lathe(points: [number, number][], segments = 20, phiStart = 0, phiLength = Math.PI * 2): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
    phiStart,
    phiLength,
  );
}

/** Lathe with a ragged / wavy bottom hem (robes, wraith tatters). */
export function raggedLathe(points: [number, number][], segments: number, raggedness: number, seed = 1): THREE.BufferGeometry {
  const g = lathe(points, segments);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const bottomY = points[0][1];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - bottomY) < 1e-4) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const a = Math.atan2(z, x);
      const n = Math.sin(a * 7 + seed) * 0.5 + Math.sin(a * 13 + seed * 2.1) * 0.35 + Math.sin(a * 3 + seed * 0.7) * 0.15;
      pos.setY(i, y + n * raggedness - raggedness * 0.3);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Bent cone for crooked wizard hats: stacked frustums following a curve. */
export function crookedCone(baseRadius: number, height: number, bend: number, segments = 5, radial = 14): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let y = 0;
  let x = 0;
  let angle = 0;
  const segH = height / segments;
  for (let i = 0; i < segments; i++) {
    const r0 = baseRadius * (1 - i / segments);
    const r1 = baseRadius * (1 - (i + 1) / segments);
    const g = new THREE.CylinderGeometry(Math.max(0.004, r1), r0, segH * 1.08, radial, 1, true);
    g.translate(0, segH / 2, 0);
    g.rotateZ(-angle);
    g.translate(x, y, 0);
    parts.push(g);
    y += Math.cos(angle) * segH;
    x += Math.sin(angle) * segH;
    angle += bend * (i / segments) * 1.4;
  }
  const merged = mergeSimple(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Merge non-indexed-compatible geometries (positions + normals + uvs). */
export function mergeSimple(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = geoms.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o = 0;
  for (const g of list) {
    const p = g.attributes.position.array as Float32Array;
    pos.set(p, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array as Float32Array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const g of geoms) g.dispose();
  return out;
}

/** Glowing eye pair. */
export function eyes(color: THREE.ColorRepresentation, spacing: number, size: number, intensity = 4): THREE.Group {
  const g = new THREE.Group();
  const geom = new THREE.SphereGeometry(size, 10, 8);
  const m = glow(color, intensity);
  const l = new THREE.Mesh(geom, m);
  const r = new THREE.Mesh(geom, m);
  l.position.x = -spacing / 2;
  r.position.x = spacing / 2;
  g.add(l, r);
  return g;
}

/** Animated cloth plane (capes, banners). Call `update` each frame. */
export class Cloth {
  readonly mesh: THREE.Mesh;
  private base: Float32Array;
  private geom: THREE.PlaneGeometry;
  private t = Math.random() * 10;

  constructor(width: number, length: number, material: THREE.Material, segW = 5, segH = 8) {
    this.geom = new THREE.PlaneGeometry(width, length, segW, segH);
    // hang from the top edge
    this.geom.translate(0, -length / 2, 0);
    this.base = (this.geom.attributes.position.array as Float32Array).slice();
    this.mesh = new THREE.Mesh(this.geom, material);
    this.mesh.castShadow = true;
  }

  /** lift: 0..1 how much the cloth blows back (speed); flutter amplitude. */
  update(dt: number, lift: number, flutter = 1): void {
    this.t += dt * (2.5 + lift * 6);
    const pos = this.geom.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const b = this.base;
    let minY = 0;
    for (let i = 0; i < b.length; i += 3) minY = Math.min(minY, b[i + 1]);
    for (let i = 0; i < b.length; i += 3) {
      const x = b[i];
      const y = b[i + 1];
      const k = minY !== 0 ? y / minY : 0; // 0 at the top edge → 1 at the hem
      const wave = Math.sin(this.t + k * 4 + x * 3) * 0.05 * k * flutter;
      const back = -k * k * (0.08 + lift * 0.55);
      arr[i] = x;
      arr[i + 1] = y + k * lift * 0.18 * k;
      arr[i + 2] = b[i + 2] + back + wave;
    }
    pos.needsUpdate = true;
    this.geom.computeVertexNormals();
  }
}

export function setShadows(root: THREE.Object3D, cast: boolean, receive = false): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = cast && !(m.material as THREE.Material & { blending?: number }).transparent;
      m.receiveShadow = receive;
    }
  });
}
