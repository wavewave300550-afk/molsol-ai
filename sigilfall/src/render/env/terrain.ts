/**
 * Sculpted terrain.
 *
 *  - buildGridTerrain: a heightfield whose grid is warped so vertices concentrate around
 *    the battle arena (≈0.45 u spacing there) and thin out toward the fogged horizon.
 *  - buildIsland: a floating platform (tower, altar, rift) — a polar top surface with an
 *    irregular rim plus a craggy rock underside that tapers into hanging spires.
 *
 * Each theme supplies `height(x, z)` and `paint(...)`; paint writes the macro colour into
 * vertex colours and returns the per-vertex mask (paving, glowing cracks) read by
 * terrainMaterial. Colours are computed after normals so cliffs can be painted by slope.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, smooth } from './util';

export type HeightFn = (x: number, z: number) => number;
/** write the colour into `out`; return [paving, cracks] mask (0..1 each) */
export type PaintFn = (x: number, z: number, y: number, ny: number, out: THREE.Color) => [number, number] | void;

export interface GridTerrainSpec {
  sx: number;
  z0: number;
  z1: number;
  nx: number;
  nz: number;
  /** 0 = uniform grid, 1 = strongly concentrated around the centre */
  focus?: number;
  height: HeightFn;
  paint: PaintFn;
}

function warp(u: number, focus: number): number {
  const a = 1 - focus * 0.7;
  const s = Math.sign(u), v = Math.abs(u);
  return s * (a * v + (1 - a) * v * v * v);
}

function paintGeometry(g: THREE.BufferGeometry, paint: PaintFn): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const mask = new Float32Array(n * 2);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    c.setRGB(1, 1, 1);
    const m = paint(x, z, y, nor.getY(i), c);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    if (m) {
      mask[i * 2] = m[0];
      mask[i * 2 + 1] = m[1];
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMask', new THREE.BufferAttribute(mask, 2));
}

export function buildGridTerrain(spec: GridTerrainSpec): THREE.BufferGeometry {
  const focus = spec.focus ?? 0.6;
  const nx = spec.nx;
  const backRows = Math.round(spec.nz * (-spec.z0) / (spec.z1 - spec.z0));
  const frontRows = spec.nz - backRows;
  const xs: number[] = [];
  for (let i = 0; i <= nx; i++) xs.push(warp((i / nx) * 2 - 1, focus) * spec.sx);
  const zs: number[] = [];
  for (let j = backRows; j > 0; j--) zs.push(warp(j / backRows, focus) * spec.z0);
  for (let j = 0; j <= frontRows; j++) zs.push(warp(j / frontRows, focus) * spec.z1);
  const W = xs.length, H = zs.length;
  const pos = new Float32Array(W * H * 3);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = xs[i], z = zs[j];
      pos.set([x, spec.height(x, z), z], (j * W + i) * 3);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < H - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      // alternate the diagonal to avoid directional artefacts
      if ((i + j) & 1) idx.push(a, c, b, b, c, d);
      else idx.push(a, c, d, a, d, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  paintGeometry(g, spec.paint);
  g.computeBoundingSphere();
  return g;
}

export interface IslandSpec {
  /** rim radius as a function of angle */
  radius: (a: number) => number;
  rings: number;
  segs: number;
  height: HeightFn;
  paint: PaintFn;
  /** underside depth and colour painter */
  depth: number;
  underPaint: (x: number, y: number, z: number, t: number, out: THREE.Color) => void;
  /** vertical lip below the rim before the underside starts tapering */
  lip?: number;
  seed?: number;
}

/** Floating platform: polar top + tapering rock underside (merged, crisp rim edge). */
export function buildIsland(spec: IslandSpec): THREE.BufferGeometry {
  const NR = spec.rings, NS = spec.segs;
  const seed = spec.seed ?? 3;
  // ---- top
  const tp: number[] = [];
  const ti: number[] = [];
  tp.push(0, spec.height(0, 0), 0);
  for (let j = 1; j <= NR; j++) {
    const f = Math.pow(j / NR, 0.85);
    for (let k = 0; k < NS; k++) {
      const a = (k / NS) * Math.PI * 2;
      const r = spec.radius(a) * f;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      tp.push(x, spec.height(x, z), z);
    }
  }
  for (let k = 0; k < NS; k++) ti.push(0, 1 + ((k + 1) % NS), 1 + k);
  for (let j = 1; j < NR; j++) {
    const r0 = 1 + (j - 1) * NS, r1 = 1 + j * NS;
    for (let k = 0; k < NS; k++) {
      const k1 = (k + 1) % NS;
      ti.push(r0 + k, r0 + k1, r1 + k, r0 + k1, r1 + k1, r1 + k);
    }
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  top.setIndex(ti);
  top.computeVertexNormals();
  paintGeometry(top, spec.paint);

  // ---- underside: lip, then a craggy taper to a few hanging points
  const NU = 14;
  const lip = spec.lip ?? 0.5;
  const up: number[] = [];
  const ui: number[] = [];
  const ts: number[] = [];
  for (let j = 0; j <= NU; j++) {
    const t = j / NU;
    for (let k = 0; k <= NS; k++) {
      const a = (k / NS) * Math.PI * 2;
      const R = spec.radius(a);
      const rx = Math.cos(a) * R, rz = Math.sin(a) * R;
      const yTop = spec.height(rx * 0.999, rz * 0.999);
      let r: number, y: number;
      if (j === 0) { r = R; y = yTop; }
      else if (j === 1) { r = R * 0.985; y = yTop - lip; }
      else {
        const tt = (t - 1 / NU) / (1 - 1 / NU);
        // lobed taper: a few deeper "roots" hang lower
        const lobes = 0.55 + 0.45 * Math.pow(Math.abs(Math.sin(a * 2.5 + seed)), 1.5);
        const n = fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + tt * 3, 3, seed);
        r = R * Math.pow(1 - tt, 0.9 + lobes * 0.5) * (1 + n * 0.22);
        y = yTop - lip - spec.depth * Math.pow(tt, 0.85) * (0.55 + lobes * 0.55) * (1 + n * 0.25);
      }
      up.push(Math.cos(a) * r, y, Math.sin(a) * r);
      ts.push(t);
    }
  }
  const row = NS + 1;
  for (let j = 0; j < NU; j++) {
    for (let k = 0; k < NS; k++) {
      const a = j * row + k, b = a + 1, c = a + row, d = c + 1;
      ui.push(a, b, c, b, d, c);
    }
  }
  const under = new THREE.BufferGeometry();
  under.setAttribute('position', new THREE.Float32BufferAttribute(up, 3));
  under.setIndex(ui);
  under.computeVertexNormals();
  {
    const pos = under.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      spec.underPaint(pos.getX(i), pos.getY(i), pos.getZ(i), ts[i], c);
      col.set([c.r, c.g, c.b], i * 3);
    }
    under.setAttribute('color', new THREE.BufferAttribute(col, 3));
    under.setAttribute('aMask', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  const merged = mergeGeometries([top, under], false)!;
  top.dispose();
  under.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** Common height building blocks. */
export const H = {
  /** 0 inside the rounded rectangle |x|<ax, |z|<az, rising to 1 over `soft` units outside */
  outsideRect(x: number, z: number, ax: number, az: number, soft: number): number {
    const dx = Math.max(0, Math.abs(x) - ax), dz = Math.max(0, Math.abs(z) - az);
    return smooth(0, soft, Math.hypot(dx, dz));
  },
  /** distance from point to polyline (xz) */
  distToPath(x: number, z: number, pts: [number, number][]): number {
    let best = 1e9;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const vx = bx - ax, vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
      if (d < best) best = d;
    }
    return best;
  },
};
