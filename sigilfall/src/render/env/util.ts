/**
 * Environment toolkit: seeded randomness, CPU-side value noise and the geometry Batch.
 *
 * Batch collects many small primitives, paints them with vertex colours (fake ambient
 * occlusion toward the base, colour jitter, moss/snow on upward faces) and merges them into
 * one BufferGeometry, so a whole diorama layer costs a single draw call. Every vertex also
 * carries `aExtra` = (wind sway weight, emissive glow strength) which the env materials read:
 * that lets glowing crystals and lantern cores live in the same mesh as the stone around them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ randomness
export type Rand = () => number;

/** mulberry32: tiny, fast, good enough for scattering props. */
export function rng(seed: number): Rand {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smooth(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// ------------------------------------------------------------------ value noise (CPU)
function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [-1, 1]. */
export function vnoise(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}

/** Fractal value noise in roughly [-1, 1]. */
export function fbm(x: number, z: number, oct = 4, seed = 0): number {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += vnoise(x * f, z * f, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}

// ------------------------------------------------------------------ colours
const tc = new THREE.Color();
const tc2 = new THREE.Color();

/** Mix two hex colours (sRGB hex in, hex out). */
export function mixHex(a: number, b: number, t: number): number {
  return tc.setHex(a).lerp(tc2.setHex(b), t).getHex();
}

/** Brighten (f>0) or darken (f<0) a hex colour. */
export function shade(hex: number, f: number): number {
  tc.setHex(hex);
  if (f >= 0) tc.lerp(tc2.setRGB(1, 1, 1), f);
  else tc.multiplyScalar(1 + f);
  return tc.getHex();
}

// ------------------------------------------------------------------ Batch
export interface PaintOpts {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scl?: number | [number, number, number];
  /** darken toward the base of the part (fake ambient occlusion), 0..1 */
  ao?: number;
  /** random brightness jitter per part (0..1) */
  jitter?: number;
  /** colour blended onto upward-facing surfaces (moss, snow, dust) */
  top?: number;
  topAmt?: number;
  /** wind sway weight at the top of the part (0 = rigid) */
  wind?: number;
  /** HDR emissive strength (0 = lit surface) */
  glow?: number;
  /** keep the geometry's own flat facets (crystals) — normals are recomputed per face */
  flat?: boolean;
  /** world height used as the AO reference (defaults to the part's own bounding box) */
  aoFrom?: number;
  aoTo?: number;
}

const tm = new THREE.Matrix4();
const tq = new THREE.Quaternion();
const te = new THREE.Euler();
const tv = new THREE.Vector3();
const ts = new THREE.Vector3();

export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  tris = 0;
  constructor(private rand: Rand = Math.random) {}

  get count(): number {
    return this.parts.length;
  }

  /** Add `geo` (consumed) painted `color`. */
  add(geo: THREE.BufferGeometry, color: number, o: PaintOpts = {}): this {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (o.flat || !g.attributes.normal) g.computeVertexNormals();
    const s = o.scl === undefined ? [1, 1, 1] : typeof o.scl === 'number' ? [o.scl, o.scl, o.scl] : o.scl;
    te.set(...(o.rot ?? [0, 0, 0]));
    tq.setFromEuler(te);
    tm.compose(tv.set(...(o.pos ?? [0, 0, 0])), tq, ts.set(s[0], s[1], s[2]));
    g.applyMatrix4(tm);
    this.paint(g, color, o);
    this.parts.push(g);
    this.tris += g.attributes.position.count / 3;
    return this;
  }

  /** Add an already-positioned geometry that carries its own `color` attribute (and optional aExtra). */
  addRaw(geo: THREE.BufferGeometry): this {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aExtra'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    if (!g.attributes.aExtra) g.setAttribute('aExtra', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(g);
    this.tris += n / 3;
    return this;
  }

  private paint(g: THREE.BufferGeometry, color: number, o: PaintOpts): void {
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const y0 = o.aoFrom ?? bb.min.y, y1 = o.aoTo ?? bb.max.y;
    const hgt = Math.max(1e-4, y1 - y0);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const n = pos.count;
    const cols = new Float32Array(n * 3);
    const ex = new Float32Array(n * 2);
    const base = new THREE.Color(color);
    const j = o.jitter ?? 0.08;
    base.multiplyScalar(1 - j / 2 + this.rand() * j);
    const top = o.top !== undefined ? new THREE.Color(o.top) : null;
    const topAmt = o.topAmt ?? 0.6;
    const ao = o.ao ?? 0.35;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const yt = clamp01((pos.getY(i) - y0) / hgt);
      c.copy(base);
      if (top) {
        const ny = nor.getY(i);
        const k = smooth(0.35, 0.85, ny) * topAmt;
        if (k > 0) c.lerp(top, k);
      }
      const f = 1 - ao + ao * Math.sqrt(yt);
      cols[i * 3] = c.r * f;
      cols[i * 3 + 1] = c.g * f;
      cols[i * 3 + 2] = c.b * f;
      ex[i * 2] = (o.wind ?? 0) * yt * yt;
      ex[i * 2 + 1] = o.glow ?? 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.setAttribute('aExtra', new THREE.BufferAttribute(ex, 2));
  }

  /** Merge everything added so far (and reset). Returns null when empty. */
  build(): THREE.BufferGeometry | null {
    if (!this.parts.length) return null;
    const merged = this.parts.length === 1 ? this.parts[0] : mergeGeometries(this.parts, false);
    for (const p of this.parts) if (p !== merged) p.dispose();
    this.parts = [];
    if (!merged) return null;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    return merged;
  }
}

/** Dispose every geometry/material under `root`, skipping shared cached resources. */
export function disposeTree(root: THREE.Object3D): void {
  const seen = new Set<unknown>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !seen.has(m.geometry)) {
      seen.add(m.geometry);
      m.geometry.dispose();
    }
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    const list = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const x of list) {
      if (seen.has(x)) continue;
      seen.add(x);
      // textures owned by this material (cached shared textures are flagged and kept)
      for (const v of Object.values(x as unknown as Record<string, unknown>)) {
        const t = v as THREE.Texture;
        if (t && t.isTexture && !t.userData.shared && !seen.has(t)) { seen.add(t); t.dispose(); }
      }
      const u = (x as THREE.ShaderMaterial).uniforms;
      if (u) for (const k of Object.keys(u)) {
        const t = u[k].value as THREE.Texture;
        if (t && t.isTexture && !t.userData.shared && !seen.has(t)) { seen.add(t); t.dispose(); }
      }
      x.dispose();
    }
  });
}
