/**
 * Kit: the per-theme build context. Themes push props into a few shared batches and
 * instance sets; finish() turns them into a small, fixed set of meshes:
 *
 *   near   — props around the arena (cast + receive the sun's shadow)
 *   far    — background props (receive only)
 *   gloss  — polished stone / obsidian / metal / crystal (low roughness, reflects the IBL)
 *   leaves — instanced leaf clusters (wind)
 *   grass, flowers — instanced tufts (wind)
 *   halos  — additive glow sprites
 *
 * plus whatever bespoke meshes the theme adds (terrain, water, sky, particles…).
 */
import * as THREE from 'three';
import { Halos } from './atmos';
import { flowerGeo, leafClusterGeo, tuftGeo } from './geo';
import { envUniforms, foliageMaterial, grassMaterial, propMaterial, type EnvUniforms, type FoliageMatOpts, type PropMatOpts } from './materials';
import { InstanceSet } from './nature';
import type { HeightFn } from './terrain';
import { Batch, fbm, rng, type Rand } from './util';

export class Kit {
  readonly u: EnvUniforms = envUniforms();
  readonly group = new THREE.Group();
  readonly halos = new Halos();
  readonly R: Rand;
  readonly near: Batch;
  readonly far: Batch;
  readonly gloss: Batch;
  height: HeightFn = () => 0;
  private propOpts: PropMatOpts = {};
  private glossOpts: PropMatOpts = { rough: 0.32, metal: 0.1 };
  private sets: Array<{ set: InstanceSet; cast: boolean }> = [];
  private updaters: Array<(dt: number, t: number) => void> = [];
  leaves: InstanceSet | null = null;
  grass: InstanceSet | null = null;
  flowers: InstanceSet | null = null;

  constructor(seed: number) {
    this.R = rng(seed);
    this.near = new Batch(this.R);
    this.far = new Batch(this.R);
    this.gloss = new Batch(this.R);
  }

  /** ground height incl. a tiny lift, for placing props */
  y(x: number, z: number): number {
    return this.height(x, z);
  }

  setPropMaterial(o: PropMatOpts): void {
    this.propOpts = o;
  }

  setGlossMaterial(o: PropMatOpts): void {
    this.glossOpts = o;
  }

  useLeaves(o: FoliageMatOpts = {}, cards = 22, cast = false): InstanceSet {
    if (!this.leaves) {
      this.leaves = new InstanceSet(leafClusterGeo(cards, 7), foliageMaterial(this.u, o));
      this.sets.push({ set: this.leaves, cast });
    }
    return this.leaves;
  }

  /** extra instanced foliage set with its own material (e.g. cloud puffs, glowing caps) */
  instanced(geo: THREE.BufferGeometry, mat: THREE.Material, cast = false): InstanceSet {
    const s = new InstanceSet(geo, mat);
    this.sets.push({ set: s, cast });
    return s;
  }

  useGrass(o: { sway?: number; root?: number; tip?: number } = {}, blades = 6): InstanceSet {
    if (!this.grass) {
      this.grass = new InstanceSet(tuftGeo(blades, 3, 0.2, 0.055), grassMaterial(this.u, o));
      this.sets.push({ set: this.grass, cast: false });
    }
    return this.grass;
  }

  useFlowers(): InstanceSet {
    if (!this.flowers) {
      const m = grassMaterial(this.u, { sway: 0.1, root: 0.75, tip: 1.05 });
      this.flowers = new InstanceSet(flowerGeo(5), m);
      this.sets.push({ set: this.flowers, cast: false });
    }
    return this.flowers;
  }

  /** scatter grass tufts where `density(x, z)` (0..1) allows */
  meadow(n: number, area: [number, number, number, number], density: (x: number, z: number) => number, colors: number[], size: [number, number]): void {
    const g = this.useGrass();
    const R = this.R;
    for (let i = 0; i < n * 3 && g.count < n; i++) {
      const x = area[0] + R() * (area[1] - area[0]), z = area[2] + R() * (area[3] - area[2]);
      const d = density(x, z);
      if (d <= 0 || R() > d) continue;
      const s = size[0] + (size[1] - size[0]) * R() * (0.6 + 0.4 * d);
      const ci = Math.floor((fbm(x * 0.15, z * 0.15, 2, 4) * 0.5 + 0.5) * colors.length * 0.999 + R() * 0.8) % colors.length;
      g.add(x, this.height(x, z) - 0.02, z, [s * (0.9 + R() * 0.4), s, s * (0.9 + R() * 0.4)], R() * 6.28, colors[ci], [(R() - 0.5) * 0.2, (R() - 0.5) * 0.2]);
    }
  }

  add(o: THREE.Object3D | null | undefined): void {
    if (o) this.group.add(o);
  }

  onUpdate(fn: (dt: number, t: number) => void): void {
    this.updaters.push(fn);
  }

  update(dt: number, t: number): void {
    for (const f of this.updaters) f(dt, t);
  }

  finish(): void {
    const mat = propMaterial(this.u, this.propOpts);
    const mk = (b: Batch, m: THREE.Material, cast: boolean, name: string) => {
      const g = b.build();
      if (!g) return;
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      mesh.name = name;
      this.group.add(mesh);
    };
    mk(this.near, mat, true, 'props-near');
    mk(this.far, mat, false, 'props-far');
    if (this.gloss.count) mk(this.gloss, propMaterial(this.u, this.glossOpts), true, 'props-gloss');
    else if (!this.near.count && !this.far.count) mat.dispose();
    for (const { set, cast } of this.sets) {
      const m = set.build(cast, true);
      if (m) this.group.add(m);
      else set.mat.dispose();
    }
    this.add(this.halos.build(this.u));
  }
}

// ------------------------------------------------------------------ backdrop silhouettes
export interface RidgeLayer {
  radius: number;
  /** peak height and base height */
  height: number;
  base?: number;
  color: number;
  /** colour at the foot (haze) */
  foot: number;
  /** profile roughness: low = rolling hills, high = jagged peaks */
  jag?: number;
  /** feature frequency around the circle */
  freq?: number;
  seed?: number;
  /** angular coverage in radians around -Z (default ±110°) */
  span?: number;
  /** treeline bumps */
  trees?: number;
  cx?: number;
  cz?: number;
}

/** Concentric painted ridge silhouettes (unlit, pre-hazed vertex colours, no fog). */
export function ridges(layers: RidgeLayer[]): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const cA = new THREE.Color(), cB = new THREE.Color();
  for (const L of layers) {
    const N = 160;
    const span = L.span ?? 1.92;
    const b0 = pos.length / 3;
    cA.setHex(L.color);
    cB.setHex(L.foot);
    const seed = L.seed ?? 1;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = -Math.PI / 2 - span + t * span * 2; // centred on -Z
      const x = (L.cx ?? 0) + Math.cos(a) * L.radius, z = (L.cz ?? 0) + Math.sin(a) * L.radius;
      const f = L.freq ?? 3;
      let n = fbm(t * f * 4 + seed, seed * 3.1, 4, seed) * 0.5 + 0.5;
      const jag = L.jag ?? 0.5;
      n = n * (1 - jag) + (1 - Math.abs(fbm(t * f * 7 + seed * 2, 1.7, 3, seed + 3))) * jag;
      if (L.trees) n += Math.abs(Math.sin(t * L.trees * Math.PI * 2 + seed)) * 0.08 + (fbm(t * L.trees * 3, 0.5, 2, seed) * 0.5 + 0.5) * 0.06;
      // fade the ends of the arc down so there is no visible cut
      const endFade = Math.min(1, t * 6, (1 - t) * 6);
      const top = (L.base ?? 0) + L.height * n * (0.4 + 0.6 * endFade);
      const bot = (L.base ?? 0) - 14;
      pos.push(x, top, z, x, bot, z);
      col.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b);
      if (i < N) { const k = b0 + i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = -5;
  return mesh;
}
