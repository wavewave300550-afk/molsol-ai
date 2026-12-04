import {
  type BufferGeometry,
  CircleGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Object3D,
} from "three";
import type { System } from "../core/System.ts";
import { PartBuilder } from "../geometry/PartBuilder.ts";
import type { ProjectileKind, SlowEffect } from "../plants/types.ts";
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
  /** What it looks like ("seed" or a sticky "dew" glob). */
  readonly kind: ProjectileKind;
  /** A sticky shot slows what it hits. */
  readonly slow: SlowEffect | null;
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
  kind?: ProjectileKind;
  slow?: SlowEffect | null;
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
  /** A droplet left behind a flying shot (optional effect). */
  trail?: (at: Vector3, kind: ProjectileKind) => void;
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
 * A sticky glob of sundew mucilage: a clear, slightly pink drop with a bright
 * glint and a few tiny trapped bubbles (drawn translucent, pointing +X).
 */
function dewGeometry() {
  const b = new PartBuilder();
  const body = new SphereGeometry(1, 16, 12);
  body.scale(0.2, 0.17, 0.17);
  b.add(body, { color: 0xffd3e4 });
  const core = new SphereGeometry(1, 10, 8);
  core.scale(0.1, 0.085, 0.085).translate(-0.03, -0.02, 0);
  b.add(core, { color: 0xff9cc0 });
  const glint = new SphereGeometry(1, 8, 6);
  glint.scale(0.06, 0.035, 0.045).translate(0.05, 0.11, 0.06);
  b.add(glint, { color: 0xffffff });
  for (const [x, y, z, r] of [
    [0.08, -0.05, 0.08, 0.022],
    [-0.09, 0.04, -0.07, 0.018],
    [0.02, -0.09, -0.05, 0.015],
  ] as const) {
    const bubble = new SphereGeometry(1, 6, 4);
    bubble.scale(r, r, r).translate(x, y, z);
    b.add(bubble, { color: 0xfff4f8 });
  }
  return b.build();
}

/** A stretchy string of goo trailing behind a glob (tail at -X). */
function dewStringGeometry() {
  const g = new SphereGeometry(1, 10, 6);
  g.scale(0.5, 0.055, 0.055).translate(-0.42, 0, 0);
  return g;
}

/** One kind of shot's meshes: body, trailing streak and ground shadow (three draw calls, whatever the count). */
interface Look {
  body: InstancedMesh;
  streak: InstancedMesh;
  shadow: InstancedMesh;
  /** Squash-and-stretch wobble in flight (sticky globs jiggle). */
  wobble: number;
  /** Spin about the flight direction. */
  spin: boolean;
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
  private readonly looks: Record<ProjectileKind, Look>;
  private readonly capacity: number;
  private nextId = 1;
  private trailClock = 0;
  /** Seeds fired / spent, for tests and diagnostics. */
  readonly stats = { fired: 0, hits: 0, exited: 0 };

  constructor(options: ProjectileSystemOptions) {
    this.o = options;
    const capacity = options.capacity ?? 96;
    this.capacity = capacity;
    const shadowGeometry = new CircleGeometry(0.17, 14);
    const shadowMaterial = new MeshBasicMaterial({ color: 0x1f3317, transparent: true, opacity: 0.2, depthWrite: false });
    const instanced = (name: string, geometry: BufferGeometry, material: Material, order: number) => {
      const mesh = new InstancedMesh(geometry, material, capacity);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.count = 0;
      options.layer.add(mesh);
      return mesh;
    };
    const seedStreak = cartoon({ color: 0xd9f5a6, transparent: true, opacity: 0.55, rim: 0.2 });
    seedStreak.depthWrite = false;
    const dewBody = cartoon({ vertexColors: true, transparent: true, opacity: 0.78, rim: 0.65 });
    dewBody.depthWrite = false;
    const dewString = cartoon({ color: 0xffe2ec, transparent: true, opacity: 0.5, rim: 0.4 });
    dewString.depthWrite = false;
    this.looks = {
      seed: {
        shadow: instanced("seed-shadows", shadowGeometry, shadowMaterial, 1),
        body: instanced("seeds", seedGeometry(), cartoon({ vertexColors: true, rim: 0.35 }), 0),
        streak: instanced("seed-streaks", streakGeometry(), seedStreak, 2),
        wobble: 0,
        spin: true,
      },
      dew: {
        shadow: instanced("dew-shadows", shadowGeometry, shadowMaterial, 1),
        body: instanced("dew-globs", dewGeometry(), dewBody, 3),
        streak: instanced("dew-strings", dewStringGeometry(), dewString, 2),
        wobble: 1,
        spin: false,
      },
    };
  }

  get projectiles(): readonly Projectile[] {
    return this.live;
  }

  spawn(spec: SpawnProjectile): Projectile {
    if (this.live.length >= this.capacity) this.live.shift(); // oldest makes way
    const p: Projectile = {
      id: this.nextId++,
      row: spec.row,
      damage: spec.damage,
      speed: spec.speed,
      laneZ: spec.laneZ,
      sourceId: spec.sourceId,
      kind: spec.kind ?? "seed",
      slow: spec.slow ?? null,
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
      if (!p.spent && trail) this.o.trail!(p.position, p.kind);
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
    for (const kind of Object.keys(this.looks) as ProjectileKind[]) {
      const look = this.looks[kind];
      let n = 0;
      for (const p of this.live) {
        if (p.spent || p.kind !== kind) continue;
        // Shrink away over the last stretch before the exit, so shots never pop.
        const fade = Math.max(0, Math.min(1, (this.o.exitX - p.position.x) / 0.8));
        const grow = Math.min(1, p.age / 0.06);
        const k = Math.max(1e-3, fade * (0.55 + 0.45 * grow));
        // Sticky globs jiggle: stretch along the flight and squeeze across, out of phase.
        const jiggle = look.wobble * Math.sin(p.spin * 1.1) * 0.13;
        _q.setFromAxisAngle(_x, look.spin ? p.spin : Math.sin(p.spin * 0.5) * 0.4);
        _s.set(k * (1.12 + jiggle), k * (1 - jiggle * 0.7), k * (1 - jiggle * 0.7));
        _m.compose(p.position, _q, _s);
        look.body.setMatrixAt(n, _m);
        // The streak grows in over the first moments of flight.
        const tail = k * Math.min(1, p.age / 0.12) * (1 + look.wobble * Math.sin(p.spin * 0.8) * 0.18);
        _s.set(Math.max(1e-3, tail), k, k);
        _m.compose(p.position, _q, _s);
        look.streak.setMatrixAt(n, _m);
        const ground = this.o.groundHeight(p.position.x) + 0.015;
        const lift = Math.max(0, p.position.y - ground);
        const sk = k * Math.max(0.5, 1.1 - lift * 0.25);
        _s.set(sk * 1.3, sk, 1);
        _m.compose(_at.set(p.position.x, ground, p.position.z), _down, _s);
        look.shadow.setMatrixAt(n, _m);
        n++;
      }
      for (const mesh of [look.body, look.streak, look.shadow]) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    const geometries = new Set<BufferGeometry>();
    for (const look of Object.values(this.looks)) {
      for (const mesh of [look.body, look.streak, look.shadow]) {
        mesh.removeFromParent();
        geometries.add(mesh.geometry);
      }
    }
    for (const g of geometries) g.dispose();
  }
}
