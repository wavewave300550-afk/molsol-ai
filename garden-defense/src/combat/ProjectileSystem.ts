import {
  CircleGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Object3D,
} from "three";
import type { System } from "../core/System.ts";
import { PartBuilder } from "../geometry/PartBuilder.ts";
import { cartoon } from "../render/materials.ts";
import { damp } from "../utils/math.ts";

/** A seed in flight. Positions are world space; seeds travel towards +X along their lane. */
export interface Projectile {
  readonly id: number;
  /** Lane (grid row): it can only ever hit enemies in this lane. */
  readonly row: number;
  readonly damage: number;
  readonly speed: number;
  /** Centre line of its lane. */
  readonly laneZ: number;
  /** Who fired it (plant id), for events and debugging. */
  readonly sourceId: number;
  readonly position: Vector3;
  /** X at the start of the current step (for swept collision). */
  previousX: number;
  age: number;
  spin: number;
  /** Set once it has hit something or left the field; it is removed right after. */
  spent: boolean;
}

export interface SpawnProjectile {
  row: number;
  laneZ: number;
  sourceId: number;
  /** Where the seed appears (the plant's muzzle). */
  position: Vector3;
  /**
   * X from which this seed checks for hits on its first step: the plant's own
   * position, so an enemy standing right on top of the plant is still hit.
   */
  originX: number;
  speed: number;
  damage: number;
  /** Seconds of flight to fast-forward (the shot was due part-way through a frame). */
  advance?: number;
}

/**
 * Decides whether a seed sweeping from `fromX` to `toX` hits something; if it
 * does, it applies the hit and returns true (the seed is then spent).
 */
export type HitResolver = (projectile: Projectile, fromX: number, toX: number) => boolean;

export interface ProjectileSystemOptions {
  layer: Object3D;
  /** Seeds past this X have left the battlefield and are removed. */
  exitX: number;
  /** Ground height under a point (for the seeds' little shadows). */
  groundHeight: (x: number) => number;
  resolveHit: HitResolver;
  /** A juice droplet left behind a flying seed (optional effect). */
  trail?: (at: Vector3) => void;
  capacity?: number;
}

const MAX_AGE = 4;
const TRAIL_EVERY = 0.07;
const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _at = new Vector3();
const _x = new Vector3(1, 0, 0);
const _down = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

/** A plump, glossy seed (pointing +X), big enough to read from the camera on a phone. */
function seedGeometry() {
  const b = new PartBuilder();
  const body = new SphereGeometry(1, 14, 10);
  body.scale(0.2, 0.13, 0.13);
  b.add(body, { color: 0x6e4526 });
  const tip = new SphereGeometry(1, 10, 8);
  tip.scale(0.07, 0.08, 0.08).translate(0.15, 0, 0);
  b.add(tip, { color: 0x4d2f19 });
  const shine = new SphereGeometry(1, 10, 6);
  shine.scale(0.09, 0.035, 0.05).translate(0.03, 0.095, 0.03);
  b.add(shine, { color: 0xe2c48f });
  const glint = new SphereGeometry(1, 8, 6);
  glint.scale(0.025, 0.02, 0.02).translate(0.09, 0.1, 0.05);
  b.add(glint, { color: 0xffffff });
  return b.build();
}

/** A soft streak of juice trailing behind each seed (tail at -X). */
function streakGeometry() {
  const g = new SphereGeometry(1, 12, 8);
  g.scale(0.42, 0.1, 0.1).translate(-0.3, 0, 0);
  return g;
}

/**
 * Every seed in flight, drawn as one instanced mesh (plus one for their soft
 * ground shadows), so a five-lane barrage costs two draw calls.
 *
 * Collision is swept: each step tests the whole segment the seed travelled,
 * so fast seeds or slow frames never tunnel through a target. Seeds only
 * consider enemies in their own lane, are spent on the first hit (no double
 * damage), and are removed once they leave the battlefield.
 */
export class ProjectileSystem implements System {
  private readonly o: ProjectileSystemOptions;
  private readonly live: Projectile[] = [];
  private readonly seeds: InstancedMesh;
  private readonly streaks: InstancedMesh;
  private readonly shadows: InstancedMesh;
  private nextId = 1;
  private trailClock = 0;
  /** Seeds fired / spent, for tests and diagnostics. */
  readonly stats = { fired: 0, hits: 0, exited: 0 };

  constructor(options: ProjectileSystemOptions) {
    this.o = options;
    const capacity = options.capacity ?? 96;
    this.seeds = new InstancedMesh(seedGeometry(), cartoon({ vertexColors: true, rim: 0.35 }), capacity);
    this.seeds.name = "seeds";
    this.seeds.instanceMatrix.setUsage(DynamicDrawUsage);
    this.seeds.frustumCulled = false;
    this.seeds.count = 0;
    const streakMaterial = cartoon({ color: 0xd9f5a6, transparent: true, opacity: 0.55, rim: 0.2 });
    streakMaterial.depthWrite = false;
    this.streaks = new InstancedMesh(streakGeometry(), streakMaterial, capacity);
    this.streaks.name = "seed-streaks";
    this.streaks.instanceMatrix.setUsage(DynamicDrawUsage);
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 2;
    this.streaks.count = 0;
    const shadowMaterial = new MeshBasicMaterial({ color: 0x1f3317, transparent: true, opacity: 0.2, depthWrite: false });
    this.shadows = new InstancedMesh(new CircleGeometry(0.17, 14), shadowMaterial, capacity);
    this.shadows.name = "seed-shadows";
    this.shadows.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.shadows.count = 0;
    options.layer.add(this.shadows, this.seeds, this.streaks);
  }

  get projectiles(): readonly Projectile[] {
    return this.live;
  }

  spawn(spec: SpawnProjectile): Projectile {
    if (this.live.length >= this.seeds.instanceMatrix.count) this.live.shift(); // oldest makes way
    const p: Projectile = {
      id: this.nextId++,
      row: spec.row,
      damage: spec.damage,
      speed: spec.speed,
      laneZ: spec.laneZ,
      sourceId: spec.sourceId,
      position: spec.position.clone(),
      previousX: Math.min(spec.originX, spec.position.x),
      age: 0,
      spin: Math.random() * Math.PI * 2,
      spent: false,
    };
    this.live.push(p);
    this.stats.fired++;
    // The first step sweeps from the plant itself, so point-blank targets are hit.
    this.step(p, Math.max(0, spec.advance ?? 0), p.previousX);
    if (p.spent) this.live.splice(this.live.indexOf(p), 1);
    this.writeInstances();
    return p;
  }

  clear(): void {
    this.live.length = 0;
    this.writeInstances();
  }

  update(dt: number): void {
    this.trailClock += dt;
    const trail = this.o.trail && this.trailClock >= TRAIL_EVERY;
    if (trail) this.trailClock = 0;
    for (const p of this.live) {
      this.step(p, dt, p.position.x);
      if (!p.spent && trail) this.o.trail!(p.position);
    }
    for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i]!.spent) this.live.splice(i, 1);
    this.writeInstances();
  }

  private step(p: Projectile, dt: number, fromX: number): void {
    if (p.spent) return;
    p.previousX = fromX;
    p.age += dt;
    p.position.x += p.speed * dt;
    // Seeds leave the nozzle a little off the lane's centre line and settle onto it.
    p.position.z = damp(p.position.z, p.laneZ, 9, dt);
    p.spin += dt * 16;
    if (this.o.resolveHit(p, fromX, p.position.x)) {
      p.spent = true;
      this.stats.hits++;
      return;
    }
    if (p.position.x > this.o.exitX || p.age > MAX_AGE) {
      p.spent = true;
      this.stats.exited++;
    }
  }

  private writeInstances(): void {
    let n = 0;
    for (const p of this.live) {
      if (p.spent) continue;
      // Shrink away over the last stretch before the exit, so seeds never pop.
      const fade = Math.max(0, Math.min(1, (this.o.exitX - p.position.x) / 0.8));
      const grow = Math.min(1, p.age / 0.06);
      const k = Math.max(1e-3, fade * (0.55 + 0.45 * grow));
      _q.setFromAxisAngle(_x, p.spin);
      _s.set(k * 1.12, k, k);
      _m.compose(p.position, _q, _s);
      this.seeds.setMatrixAt(n, _m);
      // The streak grows in over the first moments of flight.
      const tail = k * Math.min(1, p.age / 0.12);
      _s.set(Math.max(1e-3, tail), k, k);
      _m.compose(p.position, _q, _s);
      this.streaks.setMatrixAt(n, _m);
      const ground = this.o.groundHeight(p.position.x) + 0.015;
      const lift = Math.max(0, p.position.y - ground);
      const sk = k * Math.max(0.5, 1.1 - lift * 0.25);
      _s.set(sk * 1.3, sk, 1);
      _m.compose(_at.set(p.position.x, ground, p.position.z), _down, _s);
      this.shadows.setMatrixAt(n, _m);
      n++;
    }
    this.seeds.count = n;
    this.streaks.count = n;
    this.shadows.count = n;
    this.seeds.instanceMatrix.needsUpdate = true;
    this.streaks.instanceMatrix.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.seeds.removeFromParent();
    this.streaks.removeFromParent();
    this.shadows.removeFromParent();
    this.seeds.geometry.dispose();
    this.streaks.geometry.dispose();
    this.shadows.geometry.dispose();
  }
}
