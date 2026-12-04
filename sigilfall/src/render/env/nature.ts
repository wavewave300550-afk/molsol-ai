/**
 * Vegetation and natural props.
 *
 * Trees are split in two: woody parts (trunk, roots, branches) go into a static Batch,
 * while leaf clusters are instances of one lumpy blob drawn by a single InstancedMesh with
 * the wind-swaying foliage material. Grass tufts, flowers, reeds and mushrooms are also
 * instanced, so a whole meadow is a handful of draw calls.
 */
import * as THREE from 'three';
import { Batch, mixHex, shade, type Rand } from './util';
import { lathe, pineTier, rockGeo, taperTube } from './geo';

// ------------------------------------------------------------------ instancing helper
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpC = new THREE.Color();

export class InstanceSet {
  private mats: number[] = [];
  private cols: number[] = [];
  constructor(readonly geo: THREE.BufferGeometry, readonly mat: THREE.Material) {}

  get count(): number {
    return this.cols.length / 3;
  }

  add(x: number, y: number, z: number, s: number | [number, number, number], rotY = 0, color = 0xffffff, tilt: [number, number] = [0, 0]): void {
    tmpE.set(tilt[0], rotY, tilt[1]);
    tmpQ.setFromEuler(tmpE);
    if (typeof s === 'number') tmpS.set(s, s, s);
    else tmpS.set(s[0], s[1], s[2]);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS);
    this.mats.push(...tmpM.elements);
    tmpC.setHex(color);
    this.cols.push(tmpC.r, tmpC.g, tmpC.b);
  }

  build(castShadow = false, receiveShadow = true): THREE.InstancedMesh | null {
    const n = this.count;
    if (!n) {
      this.geo.dispose();
      return null;
    }
    const m = new THREE.InstancedMesh(this.geo, this.mat, n);
    m.instanceMatrix.array.set(this.mats);
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.cols), 3);
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    m.computeBoundingSphere();
    return m;
  }
}

// ------------------------------------------------------------------ trees
export interface TreePalette {
  trunk: number;
  leaves: number[];
  /** highlight mixed into the upper clusters */
  sun?: number;
}

/** Broad-leaf tree: curved trunk with root flare and branches, 6–10 leaf clusters. */
export function broadleafTree(wood: Batch, leaves: InstanceSet, x: number, y: number, z: number, s: number, pal: TreePalette, R: Rand, tall = 1): void {
  const lean = (R() - 0.5) * 0.5;
  const leanZ = (R() - 0.5) * 0.3;
  const H = 2.3 * s * tall;
  const top: [number, number, number] = [lean * s, H, leanZ * s];
  wood.add(taperTube([[0, -0.2, 0], [lean * 0.2 * s, H * 0.4, leanZ * 0.1 * s], [lean * 0.7 * s, H * 0.75, leanZ * 0.6 * s], top], 0.26 * s, 0.09 * s, 8, 3), pal.trunk, { pos: [x, y, z], ao: 0.45, jitter: 0.12 });
  // root flare
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + R();
    wood.add(taperTube([[0, 0.35 * s, 0], [Math.cos(a) * 0.3 * s, 0.08 * s, Math.sin(a) * 0.3 * s], [Math.cos(a) * 0.55 * s, -0.08, Math.sin(a) * 0.55 * s]], 0.13 * s, 0.03 * s, 5, 2), shade(pal.trunk, -0.1), { pos: [x, y, z], ao: 0.3 });
  }
  // branches + clusters
  const nb = 3 + Math.floor(R() * 2);
  const clusters: Array<[number, number, number, number]> = [];
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * Math.PI * 2 + R() * 0.8;
    const by = H * (0.55 + R() * 0.25);
    const len = (0.8 + R() * 0.5) * s;
    const bx = lean * s * (by / H), bz = leanZ * s * (by / H);
    const ex = bx + Math.cos(a) * len, ez = bz + Math.sin(a) * len, ey = by + len * (0.45 + R() * 0.3);
    wood.add(taperTube([[bx, by, bz], [bx + Math.cos(a) * len * 0.5, by + len * 0.2, bz + Math.sin(a) * len * 0.5], [ex, ey, ez]], 0.09 * s, 0.035 * s, 5, 2), pal.trunk, { pos: [x, y, z], ao: 0.2 });
    clusters.push([ex, ey + 0.15 * s, ez, (0.72 + R() * 0.3) * s]);
  }
  clusters.push([top[0], top[1] + 0.45 * s, top[2], (0.95 + R() * 0.25) * s]);
  // filler clusters around the crown
  for (let i = 0; i < 3; i++) {
    const a = R() * Math.PI * 2;
    clusters.push([top[0] + Math.cos(a) * 0.75 * s, top[1] + (R() - 0.3) * 0.5 * s, top[2] + Math.sin(a) * 0.75 * s, (0.55 + R() * 0.25) * s]);
  }
  for (const [cx, cy, cz, r] of clusters) {
    const base = pal.leaves[Math.floor(R() * pal.leaves.length)];
    const hi = cy > H ? 0.35 : 0;
    const c = pal.sun ? mixHex(base, pal.sun, hi * R()) : base;
    leaves.add(x + cx, y + cy, z + cz, [r * 1.08, r * 0.86, r * 1.08], R() * 6.28, c);
  }
}

/** Conifer: trunk + 4–6 drooping star tiers (merged into the wood batch with wind). */
export function pineTree(wood: Batch, x: number, y: number, z: number, s: number, leaf: number, trunk: number, R: Rand): void {
  wood.add(taperTube([[0, -0.2, 0], [0, 1.2 * s, 0], [0, 3.4 * s, 0]], 0.16 * s, 0.04 * s, 6, 2), trunk, { pos: [x, y, z], ao: 0.4 });
  const tiers = 4 + Math.floor(R() * 2);
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = (1.25 - t * 0.85) * s;
    const yy = (0.75 + t * 2.55) * s;
    const c = mixHex(shade(leaf, -0.25), shade(leaf, 0.12), t);
    wood.add(pineTier(r, 0.95 * s, 8 + (i % 2), 0.32, i * 1.7 + R()), c, { pos: [x, y + yy, z], rot: [0, R() * 6, 0], ao: 0.35, wind: 0.25 + t * 0.4, jitter: 0.06 });
  }
}

/** Weeping willow: gnarled trunk, domed crown clusters and hanging strands. */
export function willowTree(wood: Batch, leaves: InstanceSet, x: number, y: number, z: number, s: number, pal: TreePalette, strand: number, R: Rand, strands?: InstanceSet): void {
  const H = 2.5 * s;
  const lx = (R() - 0.5) * 0.8 * s;
  wood.add(taperTube([[0, -0.2, 0], [0.25 * s, H * 0.35, 0.1 * s], [-0.1 * s + lx * 0.5, H * 0.7, 0], [lx, H, 0.15 * s]], 0.32 * s, 0.1 * s, 8, 3), pal.trunk, { pos: [x, y, z], ao: 0.5, jitter: 0.1 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + R();
    wood.add(taperTube([[0, 0.4 * s, 0], [Math.cos(a) * 0.35 * s, 0.1 * s, Math.sin(a) * 0.35 * s], [Math.cos(a) * 0.7 * s, -0.1, Math.sin(a) * 0.7 * s]], 0.15 * s, 0.03 * s, 5, 2), pal.trunk, { pos: [x, y, z], ao: 0.3 });
  }
  const crown: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + R() * 0.5;
    const rr = i === 0 ? 0 : 0.95 * s;
    crown.push([lx + Math.cos(a) * rr, H + 0.2 * s + (i === 0 ? 0.35 * s : 0), Math.sin(a) * rr, (i === 0 ? 1.0 : 0.72) * s]);
  }
  for (const [cx, cy, cz, r] of crown) leaves.add(x + cx, y + cy, z + cz, [r * 1.15, r * 0.7, r * 1.15], R() * 6.28, pal.leaves[Math.floor(R() * pal.leaves.length)]);
  // hanging strands around the crown rim
  const ns = 16;
  for (let i = 0; i < ns; i++) {
    const a = (i / ns) * Math.PI * 2 + R() * 0.3;
    const rr = (1.35 + R() * 0.35) * s;
    const len = (1.4 + R() * 1.0) * s;
    const sx = x + lx + Math.cos(a) * rr, sz = z + Math.sin(a) * rr, sy = y + H + 0.1 * s;
    if (strands) {
      // leafy curtain: one instanced strand of leaf cards, facing outward from the trunk
      strands.add(sx, sy - len / 2, sz, [0.75 * s, len / 2, 0.75 * s], Math.PI / 2 - a, mixHex(strand, pal.leaves[Math.floor(R() * pal.leaves.length)], R() * 0.5));
      continue;
    }
    const g = taperTube([[0, 0, 0], [Math.cos(a) * 0.12 * s, -len * 0.5, Math.sin(a) * 0.12 * s], [Math.cos(a) * 0.2 * s, -len, Math.sin(a) * 0.2 * s]], 0.13 * s, 0.03 * s, 4, 2);
    wood.add(g, mixHex(strand, pal.leaves[0], R() * 0.4), { pos: [sx, sy, sz], ao: -0.3, wind: 0, jitter: 0.1 });
  }
}

// ------------------------------------------------------------------ small props
export function boulder(b: Batch, x: number, y: number, z: number, r: number, color: number, R: Rand, moss?: number, detail = 1): void {
  b.add(rockGeo(r, Math.floor(R() * 1000), detail, 0.3 + R() * 0.15), color, { pos: [x, y - r * 0.08, z], rot: [0, R() * 6.28, 0], scl: [1 + R() * 0.3, 0.7 + R() * 0.35, 1 + R() * 0.2], ao: 0.4, top: moss, topAmt: moss !== undefined ? 0.75 : 0, jitter: 0.12 });
}

export function mushroom(b: Batch, x: number, y: number, z: number, s: number, cap: number, stem: number, glow = 0): void {
  b.add(lathe([[0.06, 0], [0.05, 0.2], [0.045, 0.32]], 7), stem, { pos: [x, y, z], scl: s, ao: 0.3 });
  b.add(lathe([[0.04, 0.28], [0.17, 0.3], [0.19, 0.34], [0.14, 0.42], [0.0001, 0.46]], 9), cap, { pos: [x, y, z], scl: s, ao: 0.1, glow });
}

/** Scatter helper: rejection-sample `n` points in a rectangle that pass `ok`. */
export function scatter(n: number, R: Rand, x0: number, x1: number, z0: number, z1: number, ok: (x: number, z: number) => boolean, tries = 8): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n * tries && out.length < n; i++) {
    const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0);
    if (ok(x, z)) out.push([x, z]);
  }
  return out;
}
