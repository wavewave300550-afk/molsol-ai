import { CircleGeometry, Group, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, Vector3 } from "three";
import type { System } from "../core/System.ts";
import { cartoon } from "../render/materials.ts";
import { ParticlePool } from "./ParticlePool.ts";

/** Seconds a shockwave lasts on the lawn. */
const LIFE = 0.9;

interface Wave {
  root: Group;
  rings: { mesh: Mesh; material: MeshBasicMaterial; delay: number; opacity: number }[];
  glow: Mesh;
  glowMaterial: MeshBasicMaterial;
  age: number;
  /** World units it reaches ahead (+X, towards the zombies). */
  reach: number;
  active: boolean;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const _v = new Vector3();
const RING = new RingGeometry(0.84, 1, 56);
RING.rotateX(-Math.PI / 2);
const GLOW = new CircleGeometry(1, 40);
GLOW.rotateX(-Math.PI / 2);

/**
 * The Shy Mimosa's shockwave: soft lavender and pink rings racing out across
 * the grass (stretched forward, towards the zombies it shoves), a brief glow
 * on the ground and a flurry of pink pom-pom fluff. A handful of reusable
 * meshes; nothing is allocated per wave once the pool has warmed up.
 */
export class Shockwaves implements System {
  readonly root = new Group();
  /** Lower to thin effects out on slow devices (0..1). */
  density = 1;
  private readonly waves: Wave[] = [];
  private readonly fluff: ParticlePool;

  constructor() {
    this.root.name = "shockwaves";
    this.fluff = new ParticlePool(new SphereGeometry(1, 6, 4), cartoon({ rim: 0.4 }), 90);
    this.root.add(this.fluff.mesh);
  }

  /** A shockwave from a plant at `at`, on ground at `floor`, reaching `reach` world units ahead. */
  wave(at: Vector3, floor: number, reach: number): void {
    const w = this.waves.find((x) => !x.active) ?? this.make();
    w.active = true;
    w.age = 0;
    w.reach = reach;
    w.root.visible = true;
    w.root.position.set(at.x, floor + 0.04, at.z);
    this.update(0);
    for (let i = 0; i < Math.max(1, Math.round(16 * this.density)); i++) {
      const a = rand(-1.2, 1.2);
      const speed = rand(2.2, 4.2);
      this.fluff.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * speed, rand(0.6, 2.2), Math.sin(a) * speed * 0.8),
        color: Math.random() < 0.55 ? 0xffb3d9 : Math.random() < 0.5 ? 0xe6d4ff : 0xfff2fa,
        size: rand(0.03, 0.06),
        life: rand(0.4, 0.75),
        gravity: 2.5,
        drag: 3,
      });
    }
  }

  get busy(): boolean {
    return this.waves.some((w) => w.active) || this.fluff.alive > 0;
  }

  update(dt: number): void {
    this.fluff.update(dt);
    for (const w of this.waves) {
      if (!w.active) continue;
      w.age += dt;
      for (const r of w.rings) {
        const k = Math.min(1, Math.max(0, (w.age - r.delay) / (LIFE - r.delay)));
        const grow = 1 - Math.pow(1 - k, 3);
        const size = Math.max(1e-3, w.reach * (0.18 + 0.9 * grow));
        // Stretched forward: the shove goes towards the zombies.
        r.mesh.scale.set(size * 1.15, 1, size * 0.8);
        r.mesh.position.x = size * 0.22;
        r.material.opacity = k > 0 ? r.opacity * (1 - k) : 0;
      }
      const g = Math.min(1, w.age / 0.12);
      w.glow.scale.set(w.reach * 0.75 * g, 1, w.reach * 0.55 * g);
      w.glowMaterial.opacity = Math.max(0, 0.35 * g * (1 - w.age / LIFE));
      if (w.age >= LIFE) {
        w.active = false;
        w.root.visible = false;
      }
    }
  }

  clear(): void {
    this.fluff.clear();
    for (const w of this.waves) {
      w.active = false;
      w.root.visible = false;
    }
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }

  private make(): Wave {
    const root = new Group();
    root.name = "shockwave";
    const rings: Wave["rings"] = [];
    for (const [color, delay, opacity] of [
      [0xf6eaff, 0, 0.85],
      [0xff9fcf, 0.07, 0.6],
      [0xc9b3ff, 0.16, 0.45],
    ] as const) {
      const material = new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new Mesh(RING, material);
      mesh.renderOrder = 4;
      root.add(mesh);
      rings.push({ mesh, material, delay, opacity });
    }
    const glowMaterial = new MeshBasicMaterial({ color: 0xffd6ef, transparent: true, opacity: 0, depthWrite: false });
    const glow = new Mesh(GLOW, glowMaterial);
    glow.renderOrder = 3;
    glow.position.x = 0.3;
    root.add(glow);
    root.visible = false;
    this.root.add(root);
    const w: Wave = { root, rings, glow, glowMaterial, age: 0, reach: 2.6, active: false };
    this.waves.push(w);
    return w;
  }
}
