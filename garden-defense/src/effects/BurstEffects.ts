import {
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import type { System } from "../core/System.ts";
import { cartoon } from "../render/materials.ts";
import { starGeometry } from "./CombatEffects.ts";
import { ParticlePool } from "./ParticlePool.ts";

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const _v = new Vector3();

/** Balsam petal colours: hot pink, magenta, blush and white streaks. */
const PETALS = [0xff4f9a, 0xe0337f, 0xff86b8, 0xffc2dc, 0xfff1f6, 0xc2236a] as const;
/** Ripe balsam seeds: glossy brown to near-black. */
const SEEDS = [0x4a2c17, 0x5c3a1f, 0x2e1c10, 0x6e4526] as const;
/** Pod valves: juicy greens. */
const VALVES = [0x6dbb45, 0x8fd35e, 0x4f9a3f] as const;

/** One explosion's flash, shock rings and puffs (a few reusable meshes each). */
interface Blast {
  root: Group;
  flash: Mesh;
  flashMaterial: MeshBasicMaterial;
  ring: Mesh;
  ringMaterial: MeshBasicMaterial;
  ring2: Mesh;
  ring2Material: MeshBasicMaterial;
  scorch: Mesh;
  scorchMaterial: MeshBasicMaterial;
  puffs: { mesh: Mesh; material: ReturnType<typeof cartoon>; dir: Vector3 }[];
  age: number;
  reach: number;
  active: boolean;
}

const BLAST_LIFE = 3.2;

/**
 * The Burst Balsam going off: a warm flash, two shock rings racing out across
 * the 3×3 tiles, a ring of pink-cream smoke puffs, glossy seeds flung out and
 * bouncing on the lawn, curled pod valves spinning away, a blizzard of pink
 * and white petals fluttering down, sparkles, and a soft pink scorch that
 * fades from the grass. Particles are pooled (one draw call per kind).
 */
export class BurstEffects implements System {
  readonly root = new Group();
  private readonly seeds: ParticlePool;
  private readonly petals: ParticlePool;
  private readonly valves: ParticlePool;
  private readonly sparkles: ParticlePool;
  private readonly blasts: Blast[] = [];
  /** Lower to thin effects out on slow devices (0..1). */
  density = 1;
  /** Called when a burst starts (camera shake, etc.). */
  onBurst: ((at: Vector3) => void) | null = null;

  constructor() {
    this.root.name = "burst-effects";
    this.seeds = new ParticlePool(new SphereGeometry(1, 7, 5).scale(1, 0.85, 0.9), cartoon({ rim: 0.45 }), 160);
    const petal = new SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.75, 0.32, 1).translate(0, -0.55, 0);
    this.petals = new ParticlePool(petal, cartoon({ rim: 0.25, doubleSided: true }), 220);
    this.valves = new ParticlePool(new TorusGeometry(0.75, 0.22, 5, 10, Math.PI * 1.45), cartoon({ rim: 0.3, doubleSided: true }), 48);
    this.sparkles = new ParticlePool(starGeometry(), cartoon({ rim: 0.4 }), 48);
    this.root.add(this.seeds.mesh, this.petals.mesh, this.valves.mesh, this.sparkles.mesh);
  }

  private count(n: number): number {
    return Math.max(1, Math.round(n * this.density));
  }

  private blast(): Blast {
    const free = this.blasts.find((b) => !b.active);
    if (free) return free;
    const root = new Group();
    root.name = "burst";
    const flashMaterial = new MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0, depthWrite: false });
    const flash = new Mesh(new SphereGeometry(1, 16, 12), flashMaterial);
    const ringMaterial = new MeshBasicMaterial({ color: 0xfff7e0, transparent: true, opacity: 0, depthWrite: false });
    const ring = new Mesh(new RingGeometry(0.82, 1, 48), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    const ring2Material = new MeshBasicMaterial({ color: 0xff8fbf, transparent: true, opacity: 0, depthWrite: false });
    const ring2 = new Mesh(new RingGeometry(0.7, 1, 48), ring2Material);
    ring2.rotation.x = -Math.PI / 2;
    const scorchMaterial = new MeshBasicMaterial({ color: 0x7a2e4a, transparent: true, opacity: 0, depthWrite: false });
    const scorch = new Mesh(new CircleGeometry(1, 32), scorchMaterial);
    scorch.rotation.x = -Math.PI / 2;
    for (const m of [flash, ring, ring2, scorch]) m.renderOrder = 4;
    root.add(scorch, ring, ring2, flash);
    const puffs: Blast["puffs"] = [];
    const puffGeometry = new SphereGeometry(1, 10, 7);
    for (let i = 0; i < 7; i++) {
      const material = cartoon({ color: i % 2 ? 0xffe6ef : 0xfff6e6, transparent: true, opacity: 0, rim: 0.05 });
      material.depthWrite = false;
      const mesh = new Mesh(puffGeometry, material);
      mesh.renderOrder = 4;
      root.add(mesh);
      puffs.push({ mesh, material, dir: new Vector3() });
    }
    root.visible = false;
    this.root.add(root);
    const b: Blast = { root, flash, flashMaterial, ring, ringMaterial, ring2, ring2Material, scorch, scorchMaterial, puffs, age: 0, reach: 3, active: false };
    this.blasts.push(b);
    return b;
  }

  /**
   * An explosion at `at` (the pod cluster), on ground at `floor`, reaching
   * `reach` world units out (half the 3×3 area's width).
   */
  burst(at: Vector3, floor: number, reach: number): void {
    const b = this.blast();
    b.active = true;
    b.age = 0;
    b.reach = reach;
    b.root.visible = true;
    b.root.position.set(at.x, floor, at.z);
    b.flash.position.set(0, at.y - floor, 0);
    b.ring.position.y = b.ring2.position.y = 0.04;
    b.scorch.position.y = 0.03;
    for (let i = 0; i < b.puffs.length; i++) {
      const a = (i / b.puffs.length) * Math.PI * 2 + Math.random() * 0.5;
      b.puffs[i]!.dir.set(Math.cos(a), rand(0.25, 0.6), Math.sin(a));
    }
    this.update(0);

    // Seeds: flung out in every direction, rattling down across the tiles.
    for (let i = 0; i < this.count(70); i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(1.2, reach * 1.6);
      this.seeds.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * out, rand(2.5, 6.5), Math.sin(a) * out),
        color: pick(SEEDS),
        size: rand(0.045, 0.075),
        life: rand(1.3, 2.1),
        gravity: 13,
        drag: 0.3,
        spin: 10,
        floor,
        endSize: 0.6,
      });
    }
    // Pod valves: the curled springs of the burst pods spinning away.
    for (let i = 0; i < this.count(14); i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
      this.valves.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * rand(2, 4.5), rand(3, 6), Math.sin(a) * rand(2, 4.5)),
        color: pick(VALVES),
        size: rand(0.12, 0.2),
        life: rand(1, 1.5),
        gravity: 11,
        drag: 0.6,
        spin: 22,
        floor,
        endSize: 0.4,
      });
    }
    // Petals: a pink-and-white blizzard that flutters down slowly and settles on the lawn.
    for (let i = 0; i < this.count(90); i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(0.8, reach * 1.25);
      this.petals.emit({
        position: _v.set(at.x + rand(-0.2, 0.2), at.y + rand(-0.1, 0.3), at.z + rand(-0.2, 0.2)),
        velocity: new Vector3(Math.cos(a) * out, rand(2.5, 6), Math.sin(a) * out),
        color: pick(PETALS),
        size: rand(0.09, 0.16),
        life: rand(2.2, 3.4),
        gravity: 3.2,
        drag: 2.2,
        spin: 9,
        floor: floor + 0.01,
        endSize: 0.55,
      });
    }
    for (let i = 0; i < this.count(16); i++) {
      const a = Math.random() * Math.PI * 2;
      this.sparkles.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * rand(2, 4), rand(1.5, 4.5), Math.sin(a) * rand(2, 4)),
        color: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xffe066 : 0xffb3d1,
        size: rand(0.09, 0.15),
        life: rand(0.5, 0.9),
        gravity: 2.5,
        drag: 2.4,
        spin: 12,
      });
    }
    this.onBurst?.(at);
  }

  get busy(): boolean {
    return this.blasts.some((b) => b.active) || this.seeds.alive + this.petals.alive + this.valves.alive + this.sparkles.alive > 0;
  }

  update(dt: number): void {
    this.seeds.update(dt);
    this.petals.update(dt);
    this.valves.update(dt);
    this.sparkles.update(dt);
    for (const b of this.blasts) {
      if (!b.active) continue;
      b.age += dt;
      const t = b.age;
      // Flash: pops to full size in a blink, then fades.
      const flash = Math.min(1, t / 0.07);
      b.flash.scale.setScalar(Math.max(1e-3, b.reach * (0.25 + 0.4 * flash + t * 0.6)));
      b.flashMaterial.opacity = t < 0.07 ? 0.85 : Math.max(0, 0.85 * (1 - (t - 0.07) / 0.28));
      // Shock rings race out across the tiles.
      const r1 = Math.min(1, t / 0.4);
      b.ring.scale.setScalar(Math.max(1e-3, b.reach * (0.15 + 0.95 * (1 - Math.pow(1 - r1, 3)))));
      b.ringMaterial.opacity = 0.8 * (1 - r1);
      const r2 = Math.min(1, Math.max(0, (t - 0.08) / 0.55));
      b.ring2.scale.setScalar(Math.max(1e-3, b.reach * (0.1 + 0.85 * (1 - Math.pow(1 - r2, 2)))));
      b.ring2Material.opacity = r2 > 0 ? 0.55 * (1 - r2) : 0;
      // A soft pink scorch on the grass, fading slowly.
      b.scorch.scale.setScalar(b.reach * 0.62 * Math.min(1, t / 0.15));
      b.scorchMaterial.opacity = Math.max(0, 0.28 * Math.min(1, t / 0.1) * (1 - t / BLAST_LIFE));
      // Smoke puffs billow out and up, then thin away.
      for (const p of b.puffs) {
        const k = Math.min(1, t / 1.1);
        const out = b.reach * 0.55 * (1 - Math.pow(1 - k, 2));
        p.mesh.position.set(p.dir.x * out, 0.3 + p.dir.y * out * 1.1, p.dir.z * out);
        p.mesh.scale.setScalar(Math.max(1e-3, 0.3 + k * 0.55));
        p.material.opacity = t < 0.1 ? (t / 0.1) * 0.7 : Math.max(0, 0.7 * (1 - (t - 0.1) / 1.1));
      }
      if (t >= BLAST_LIFE) {
        b.active = false;
        b.root.visible = false;
      }
    }
  }

  clear(): void {
    this.seeds.clear();
    this.petals.clear();
    this.valves.clear();
    this.sparkles.clear();
    for (const b of this.blasts) {
      b.active = false;
      b.root.visible = false;
    }
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}
