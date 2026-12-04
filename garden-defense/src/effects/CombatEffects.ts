import type { ProjectileKind } from "../plants/types.ts";
import {
  ConeGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  type MeshToonMaterial,
  Shape,
  SphereGeometry,
  Vector3,
} from "three";
import type { System } from "../core/System.ts";
import { rockGeometry } from "../geometry/organic.ts";
import { cartoon } from "../render/materials.ts";
import { ParticlePool } from "./ParticlePool.ts";

interface Puff {
  mesh: Mesh;
  material: MeshToonMaterial;
  age: number;
  life: number;
  grow: number;
  drift: Vector3;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const _v = new Vector3();

export function starGeometry(): ExtrudeGeometry {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 1 : 0.45;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 1 });
  g.translate(0, 0, -0.125);
  return g;
}

/**
 * The particle "voice" of combat: juice spray at the nozzle, a faint trail
 * behind seeds, shell chips and cartoon stars on impact, leaf confetti when a
 * plant is bitten, and dust poofs for defeats. Four instanced pools plus a few
 * puff spheres: a handful of draw calls even in a five-lane brawl.
 */
export class CombatEffects implements System {
  readonly root = new Group();
  private readonly droplets: ParticlePool;
  private readonly chips: ParticlePool;
  private readonly flakes: ParticlePool;
  private readonly stars: ParticlePool;
  /** Translucent sticky mucilage (Sticky Dew splats). */
  private readonly goo: ParticlePool;
  /** Golden spine slivers (Thorn Bastion pricks). */
  private readonly needles: ParticlePool;
  private readonly puffs: Puff[] = [];
  private nextPuff = 0;
  /** Lower to thin effects out on slow devices (0..1). */
  density = 1;

  constructor() {
    this.root.name = "combat-effects";
    this.droplets = new ParticlePool(new SphereGeometry(1, 6, 4), cartoon({ rim: 0.2 }), 220);
    this.chips = new ParticlePool(rockGeometry(5), cartoon({ rim: 0.15 }), 120);
    const flake = new SphereGeometry(1, 6, 4).scale(1, 0.16, 0.55);
    this.flakes = new ParticlePool(flake, cartoon({ rim: 0.2, doubleSided: true }), 160);
    this.stars = new ParticlePool(starGeometry(), cartoon({ rim: 0.3 }), 48);
    const gooMaterial = cartoon({ transparent: true, opacity: 0.7, rim: 0.6 });
    gooMaterial.depthWrite = false;
    this.goo = new ParticlePool(new SphereGeometry(1, 8, 6), gooMaterial, 140);
    this.goo.mesh.renderOrder = 3;
    this.needles = new ParticlePool(new ConeGeometry(0.22, 1, 5).translate(0, 0.5, 0), cartoon({ rim: 0.5 }), 60);
    this.root.add(this.droplets.mesh, this.chips.mesh, this.flakes.mesh, this.stars.mesh, this.goo.mesh, this.needles.mesh);
    const puffGeometry = new SphereGeometry(1, 12, 8);
    for (let i = 0; i < 12; i++) {
      const material = cartoon({ color: 0xffffff, transparent: true, opacity: 0, rim: 0.05 });
      material.depthWrite = false;
      const mesh = new Mesh(puffGeometry, material);
      mesh.visible = false;
      this.root.add(mesh);
      this.puffs.push({ mesh, material, age: 1, life: 1, grow: 1, drift: new Vector3() });
    }
  }

  private count(n: number): number {
    return Math.max(1, Math.round(n * this.density));
  }

  private puff(at: Vector3, color: number, size: number, grow: number, life: number, drift: Vector3): void {
    const p = this.puffs[this.nextPuff]!;
    this.nextPuff = (this.nextPuff + 1) % this.puffs.length;
    p.mesh.position.copy(at);
    p.mesh.scale.setScalar(size);
    p.material.color.set(color);
    p.age = 0;
    p.life = life;
    p.grow = grow;
    p.drift.copy(drift);
    p.mesh.visible = true;
  }

  /** Juice spray and a little puff where a seed leaves the nozzle. */
  muzzle(at: Vector3, dir: Vector3): void {
    for (let i = 0; i < this.count(9); i++) {
      _v.copy(dir).multiplyScalar(rand(2, 4.2)).add(new Vector3(rand(-1, 1), rand(-0.4, 1.1), rand(-1, 1)).multiplyScalar(0.9));
      this.droplets.emit({
        position: at,
        velocity: _v,
        color: Math.random() < 0.5 ? 0xe6f6bd : 0xbfe882,
        size: rand(0.035, 0.065),
        life: rand(0.22, 0.4),
        gravity: 7,
        drag: 1.5,
        stretch: 1.4,
      });
    }
    this.puff(at.clone().addScaledVector(dir, 0.12), 0xf2ffd9, 0.1, 3.2, 0.32, dir.clone().multiplyScalar(0.8));
  }

  /** A faint droplet left behind a flying shot (juice for seeds, a sticky drip for dew). */
  trail(at: Vector3, kind: ProjectileKind = "seed"): void {
    if (kind === "samara") {
      // A whirling samara sheds the odd fleck of papery wing.
      if (Math.random() < 0.45) return;
      this.flakes.emit({
        position: at,
        velocity: new Vector3(rand(-0.4, 0.4), rand(-0.3, 0.2), rand(-0.4, 0.4)),
        color: Math.random() < 0.5 ? 0xe9823a : 0xf2b04e,
        size: rand(0.035, 0.06),
        life: rand(0.35, 0.6),
        gravity: 1.2,
        drag: 2.5,
        spin: rand(-12, 12),
      });
      return;
    }
    if (kind === "dew") {
      this.goo.emit({
        position: at,
        velocity: new Vector3(rand(-0.15, 0.15), rand(-0.6, -0.2), rand(-0.15, 0.15)),
        color: 0xffd0e2,
        size: rand(0.028, 0.045),
        life: rand(0.3, 0.45),
        gravity: 6,
        stretch: 1.6,
      });
      return;
    }
    this.droplets.emit({
      position: at,
      velocity: new Vector3(rand(-0.3, 0.3), rand(-0.1, 0.4), rand(-0.3, 0.3)),
      color: 0xd8f2a8,
      size: rand(0.025, 0.04),
      life: rand(0.18, 0.3),
      gravity: 2,
    });
  }

  /** A sundew flicking a glob: a few sticky strings and droplets spraying off the leaf tip. */
  dewMuzzle(at: Vector3, dir: Vector3): void {
    for (let i = 0; i < this.count(6); i++) {
      _v.copy(dir).multiplyScalar(rand(1.2, 2.6)).add(new Vector3(rand(-0.8, 0.8), rand(-0.2, 0.9), rand(-0.8, 0.8)));
      this.goo.emit({
        position: at,
        velocity: _v,
        color: Math.random() < 0.6 ? 0xffd6e6 : 0xfff0f5,
        size: rand(0.03, 0.055),
        life: rand(0.25, 0.45),
        gravity: 7,
        drag: 2,
        stretch: 1.8,
      });
    }
  }

  /** A sticky glob bursting on a zombie: gloopy droplets and strings, a pink-clear splash. */
  splat(at: Vector3, incoming: Vector3, floor: number): void {
    const back = incoming.clone().negate();
    for (let i = 0; i < this.count(12); i++) {
      this.goo.emit({
        position: at,
        velocity: new Vector3(rand(-1.3, 1.3), rand(0.2, 2.2), rand(-1.3, 1.3)).addScaledVector(back, rand(0.4, 1.4)),
        color: i % 3 === 0 ? 0xff9cc0 : i % 3 === 1 ? 0xffd6e6 : 0xfff4f8,
        size: rand(0.04, 0.085),
        life: rand(0.45, 0.8),
        gravity: 9,
        drag: 1.4,
        stretch: 1.2,
        floor,
        endSize: 0.7,
      });
    }
    this.puff(at, 0xffe4ef, 0.14, 2.4, 0.3, back.multiplyScalar(0.3));
  }

  /** Thorns: golden spine slivers and bright sparks fly at whatever just bit. */
  thorns(at: Vector3, floor: number): void {
    for (let i = 0; i < this.count(7); i++) {
      this.needles.emit({
        position: at,
        velocity: new Vector3(rand(0.6, 2.6), rand(0.6, 2.4), rand(-1.4, 1.4)),
        color: Math.random() < 0.5 ? 0xffd34d : 0xfff0a8,
        size: rand(0.05, 0.085),
        life: rand(0.35, 0.6),
        gravity: 9,
        stretch: 0.8,
        floor,
      });
    }
    for (let i = 0; i < this.count(3); i++) {
      this.stars.emit({
        position: at,
        velocity: new Vector3(rand(0.8, 1.8), rand(1, 2), rand(-1, 1)),
        color: i % 2 ? 0xffe066 : 0xffffff,
        size: rand(0.06, 0.09),
        life: rand(0.25, 0.4),
        gravity: 2,
        drag: 2.5,
        spin: 12,
      });
    }
  }

  /** Shell chips, juice and cartoon stars where a seed smacks into something. */
  impact(at: Vector3, incoming: Vector3, floor: number): void {
    const back = incoming.clone().negate();
    for (let i = 0; i < this.count(7); i++) {
      this.chips.emit({
        position: at,
        velocity: back.clone().multiplyScalar(rand(1, 2.5)).add(new Vector3(rand(-1.2, 1.2), rand(1, 3), rand(-1.2, 1.2))),
        color: Math.random() < 0.6 ? 0x6b4a2c : 0xc9a673,
        size: rand(0.03, 0.055),
        life: rand(0.5, 0.8),
        gravity: 12,
        spin: 18,
        floor,
      });
    }
    for (let i = 0; i < this.count(7); i++) {
      this.droplets.emit({
        position: at,
        velocity: new Vector3(rand(-1.5, 1.5), rand(0.5, 2.4), rand(-1.5, 1.5)).addScaledVector(back, 1.2),
        color: 0xd8f2a8,
        size: rand(0.03, 0.05),
        life: rand(0.25, 0.4),
        gravity: 8,
        stretch: 1,
      });
    }
    for (let i = 0; i < this.count(3); i++) {
      const a = (i / 3) * Math.PI * 2 + Math.random();
      this.stars.emit({
        position: at,
        velocity: new Vector3(Math.cos(a) * 1.6, rand(1.2, 2.2), Math.sin(a) * 1.6).addScaledVector(back, 0.8),
        color: i % 2 ? 0xffe066 : 0xfff3b0,
        size: rand(0.07, 0.1),
        life: rand(0.35, 0.5),
        gravity: 3,
        drag: 2,
        spin: 10,
      });
    }
    this.puff(at, 0xfffbe8, 0.12, 2.6, 0.28, back.multiplyScalar(0.5));
  }

  /** Leaves shaken loose when a plant is bitten. */
  leafHurt(at: Vector3, floor: number, wilt = 0): void {
    for (let i = 0; i < this.count(6); i++) {
      this.flakes.emit({
        position: at.clone().add(new Vector3(rand(-0.3, 0.3), rand(0, 0.4), rand(-0.3, 0.3))),
        velocity: new Vector3(rand(-1.4, 1.4), rand(1, 2.6), rand(-1.4, 1.4)),
        color: Math.random() < wilt ? 0xc9b05c : Math.random() < 0.5 ? 0x5fb34a : 0x8bd065,
        size: rand(0.07, 0.11),
        life: rand(0.8, 1.2),
        gravity: 4,
        drag: 1.6,
        spin: 9,
        floor,
        endSize: 0.6,
      });
    }
  }

  /** A plant wilting away: leaf confetti and a soft dust cloud. */
  plantDeath(at: Vector3, floor: number): void {
    for (let i = 0; i < this.count(14); i++) {
      this.flakes.emit({
        position: at.clone().add(new Vector3(rand(-0.4, 0.4), rand(0.1, 0.8), rand(-0.4, 0.4))),
        velocity: new Vector3(rand(-1.6, 1.6), rand(1.2, 3), rand(-1.6, 1.6)),
        color: [0x8bd065, 0xc9b05c, 0xb38b4a, 0x6fae4c][i % 4]!,
        size: rand(0.08, 0.13),
        life: rand(1, 1.5),
        gravity: 3.5,
        drag: 1.4,
        spin: 8,
        floor,
        endSize: 0.5,
      });
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      this.puff(at.clone().add(new Vector3(Math.cos(a) * 0.3, 0.2, Math.sin(a) * 0.3)), 0xe6d2b0, 0.22, 3, 0.6, new Vector3(Math.cos(a) * 0.4, 0.5, Math.sin(a) * 0.4));
    }
  }

  /** A defeated zombie hitting the dirt (or vanishing into it). */
  dustPoof(at: Vector3, floor: number, big = 1): void {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.random();
      this.puff(
        at.clone().add(new Vector3(Math.cos(a) * 0.4 * big, 0.15, Math.sin(a) * 0.4 * big)),
        i % 2 ? 0xe9dcc2 : 0xd9c7a3,
        0.2 * big,
        2.3,
        0.6,
        new Vector3(Math.cos(a) * 0.7, 0.45, Math.sin(a) * 0.7),
      );
    }
    for (let i = 0; i < this.count(10); i++) {
      this.chips.emit({
        position: at,
        velocity: new Vector3(rand(-2, 2), rand(1.5, 3.5), rand(-2, 2)),
        color: Math.random() < 0.5 ? 0x7a5236 : 0x9c7350,
        size: rand(0.04, 0.07),
        life: rand(0.6, 0.9),
        gravity: 12,
        spin: 14,
        floor,
      });
    }
  }

  get busy(): boolean {
    return (
      this.droplets.alive + this.chips.alive + this.flakes.alive + this.stars.alive + this.goo.alive + this.needles.alive > 0 ||
      this.puffs.some((p) => p.mesh.visible)
    );
  }

  update(dt: number): void {
    this.droplets.update(dt);
    this.chips.update(dt);
    this.flakes.update(dt);
    this.stars.update(dt);
    this.goo.update(dt);
    this.needles.update(dt);
    for (const p of this.puffs) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.drift, dt);
      p.mesh.scale.multiplyScalar(1 + (p.grow - 1) * dt / p.life * (1 - t));
      p.material.opacity = Math.sin(Math.min(1, t * 1.8) * Math.PI) * 0.7;
    }
  }

  clear(): void {
    this.droplets.clear();
    this.chips.clear();
    this.flakes.clear();
    this.stars.clear();
    this.goo.clear();
    this.needles.clear();
    for (const p of this.puffs) p.mesh.visible = false;
  }
}
