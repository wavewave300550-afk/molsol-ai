import {
  AdditiveBlending,
  type Camera,
  Color,
  DynamicDrawUsage,
  Euler,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  type MeshToonMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  type Ray,
  Vector3,
} from "three";
import type { SfxName } from "../audio/sfx.ts";
import { ECONOMY_CONFIG } from "../config.ts";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { ParticlePool } from "../effects/ParticlePool.ts";
import { cartoon } from "../render/materials.ts";
import { easeOutBack, easeOutCubic } from "../utils/easing.ts";
import type { BloomBank } from "./BloomBank.ts";
import { BUD_HEIGHT, budBodyGeometry, floatingPetalGeometry, glowMap } from "./budArt.ts";

/** Where a collected bud flies to: a world point in front of the camera and the size it shrinks to there. */
export interface CounterTarget {
  position: Vector3;
  /** World height the bud should have on arrival (matches the counter's icon on screen). */
  size: number;
}

export interface BloomBudOptions {
  /** Scene group the buds and their glow live in. */
  layer: Object3D;
  bank: BloomBank;
  events: EventBus<GameEvents>;
  /** Lawn area buds may hover over (world X/Z). */
  area: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Lawn height at a world X. */
  groundHeight: (x: number) => number;
  /** Faces the halos at the camera and keeps a flying bud's on-screen size smooth. */
  camera?: Camera;
  /** The energy counter on screen; without one, collected buds float up and away. */
  counterTarget?: () => CounterTarget | null;
  audio?: { play(name: SfxName, options?: { pitch?: number; volume?: number; pan?: number }): boolean };
  random?: () => number;
  /** Energy per bud (default from ECONOMY_CONFIG). */
  value?: number;
  /** Seconds between buds (default from ECONOMY_CONFIG). */
  interval?: number;
  /** Seconds an uncollected bud lasts (default from ECONOMY_CONFIG). */
  lifetime?: number;
  /** Seconds before the first bud (default: one interval). */
  firstDelay?: number;
  /** Most buds alive at once (on the lawn or flying). */
  capacity?: number;
}

/** Settings a level can change when the field is reset. */
export interface BloomBudSettings {
  /** Seconds between buds drifting down from the sky. */
  interval?: number;
  /** Seconds before the first sky bud. */
  firstDelay?: number;
}

type BudState = "falling" | "popping" | "floating" | "flying";

/** Where a bud came from: drifting down from the sky, or released by a plant. */
export type BudSource = "sky" | "plant";

/** A Bloom bud, from appearing over the lawn to reaching the counter. */
export interface BloomBud {
  readonly id: number;
  readonly value: number;
  readonly source: BudSource;
  state: BudState;
  /** Seconds since it appeared. */
  age: number;
  /** Where it hovers once it has drifted down. */
  readonly rest: Vector3;
  /** Current world position (centre of the bud). */
  readonly position: Vector3;
  /** Current world scale (1 = BUD_HEIGHT world units tall). */
  scale: number;
  readonly phase: number;
  /** +1 or -1: which way it turns and its petals orbit. */
  readonly turn: number;
  /** Seconds into the flight to the counter (flying only). */
  flight: number;
  readonly from: Vector3;
  readonly to: Vector3;
  toScale: number;
  fromScale: number;
  moteClock: number;
}

/** Options for a bud a plant releases. */
export interface ReleaseOptions {
  /** Energy it is worth (default: the usual bud value). */
  value?: number;
  /** The releasing plant's tile centre: the bud settles near it, a little towards the player. */
  near?: { x: number; z: number };
}

/** World height of a resting bud's centre above the lawn. */
const HOVER = 1.25;
/** How far above its resting place a bud first appears. */
const DROP = 4.4;
/** Seconds to drift down from the sky. */
const FALL = 2.4;
/** World scale of a resting bud. */
const BUD_SCALE = 1.1;
/** Seconds of shrinking away at the end of an uncollected bud's life. */
const VANISH = 0.5;
/** Seconds of gentle blinking before it starts to vanish. */
const WARN = 3;
/** Seconds from tap to counter. */
const FLY = 0.72;
/** Seconds a released bud takes to hop from its plant to its hovering spot. */
const POP = 0.95;
/** Hover height of a released bud: lower than sky buds, over its plant's feet. */
const POP_HOVER = 0.8;
/** Default capacity: enough for every Lantern on a full lawn plus the sky's buds. */
const CAPACITY = 40;
/** Generous world-space pick radius around a bud (fingers are not precise). */
const HIT_RADIUS = 1.15;
const PETALS = 4;
/** Depth in front of the camera used when no counter is available. */
const FALLBACK_RISE = 6;

const _m = new Matrix4();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _e = new Euler();
const _s = new Vector3();
const _p = new Vector3();
const _v = new Vector3();
const _c = new Color();
const _flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const _a = new Vector3();
const _b = new Vector3();
const _n0 = new Vector3();
const _n1 = new Vector3();
const _ndc = new Vector3();
const _fwd = new Vector3();

const smooth = (t: number) => t * t * (3 - 2 * t);

function bezier(out: Vector3, p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: number): Vector3 {
  const u = 1 - t;
  return out
    .copy(p0)
    .multiplyScalar(u * u * u)
    .addScaledVector(p1, 3 * u * u * t)
    .addScaledVector(p2, 3 * u * t * t)
    .addScaledVector(p3, t * t * t);
}

/**
 * Bloom Energy collectibles. Every few seconds a glowing bud drifts down onto
 * a random spot over the lawn and hovers there, bobbing and turning, with
 * loose petals circling it and pollen motes rising off it. Tap it (or swipe
 * over it) and it pops, then flies to the energy counter, where its energy is
 * banked. Left alone, it blinks softly near the end of its life and fades away.
 *
 * Every bud shares a handful of instanced meshes (bodies, petals, halos, light
 * pools, motes, petal confetti): about six draw calls however many there are.
 */
export class BloomBuds implements System {
  private readonly o: BloomBudOptions;
  private readonly live: BloomBud[] = [];
  private readonly bodies: InstancedMesh;
  private readonly petals: InstancedMesh;
  private readonly halos: InstancedMesh;
  private readonly pools: InstancedMesh;
  private readonly motes: ParticlePool;
  private readonly confetti: ParticlePool;
  private readonly bodyMaterial: MeshToonMaterial;
  private readonly random: () => number;
  private readonly capacity: number;
  private spawnClock: number;
  private settings: Required<BloomBudSettings>;
  private time = 0;
  private nextId = 1;
  /** 0 holds the buds still (reduced-motion preference); they still drift down and fly. */
  motion = 1;
  /** Counts for tests and diagnostics. */
  readonly stats = { spawned: 0, released: 0, collected: 0, banked: 0, expired: 0, overflow: 0 };

  constructor(options: BloomBudOptions) {
    this.o = options;
    this.random = options.random ?? Math.random;
    this.capacity = options.capacity ?? CAPACITY;
    const interval = options.interval ?? ECONOMY_CONFIG.bud.interval;
    this.settings = { interval, firstDelay: options.firstDelay ?? interval };
    this.spawnClock = -this.settings.firstDelay;

    this.bodyMaterial = cartoon({ vertexColors: true, rim: 0.45 });
    this.bodyMaterial.emissive.set(0x3d3409);
    this.bodies = this.instanced(budBodyGeometry(), this.bodyMaterial, this.capacity, "bloom-buds");
    const petalMaterial = cartoon({ vertexColors: true, rim: 0.4, doubleSided: true });
    petalMaterial.emissive.set(0x2e2806);
    this.petals = this.instanced(floatingPetalGeometry(), petalMaterial, this.capacity * PETALS, "bloom-petals");

    const glow = (opacity: number) =>
      new MeshBasicMaterial({
        map: glowMap(),
        color: 0xffffff,
        transparent: true,
        opacity,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
    // Halos glow through foliage in front of them, so a bud is never lost.
    const haloMaterial = glow(1);
    haloMaterial.depthTest = false;
    this.halos = this.instanced(new PlaneGeometry(1, 1), haloMaterial, this.capacity, "bloom-halos");
    this.halos.renderOrder = 8;
    this.pools = this.instanced(new PlaneGeometry(1, 1), glow(1), this.capacity, "bloom-light-pools");
    this.pools.renderOrder = 1;
    for (const mesh of [this.halos, this.pools]) mesh.setColorAt(0, new Color(1, 1, 1));

    const moteMaterial = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.motes = new ParticlePool(new IcosahedronGeometry(1, 1), moteMaterial, 160);
    this.motes.mesh.name = "bloom-motes";
    this.motes.mesh.renderOrder = 9;
    this.confetti = new ParticlePool(floatingPetalGeometry(), petalMaterial, 64);
    this.confetti.mesh.name = "bloom-confetti";
    options.layer.add(this.pools, this.bodies, this.petals, this.confetti.mesh, this.halos, this.motes.mesh);
  }

  private instanced(geometry: ConstructorParameters<typeof InstancedMesh>[0], material: MeshBasicMaterial | MeshToonMaterial, count: number, name: string): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.count = 0;
    return mesh;
  }

  get value(): number {
    return this.o.value ?? ECONOMY_CONFIG.bud.value;
  }

  /** Seconds between sky buds. */
  get interval(): number {
    return this.settings.interval;
  }

  get lifetime(): number {
    return this.o.lifetime ?? ECONOMY_CONFIG.bud.lifetime;
  }

  /** Buds on the lawn and in flight. */
  get buds(): readonly BloomBud[] {
    return this.live;
  }

  /** Seconds until the next bud appears. */
  get nextSpawnIn(): number {
    return -this.spawnClock;
  }

  /** Can be tapped: drifting down or hovering, and not yet vanished. */
  isCollectable(bud: BloomBud): boolean {
    return bud.state !== "flying" && bud.age < this.lifetime && this.live.includes(bud);
  }

  /** Puts a bud over the lawn now (at `at`, or a random free spot). */
  spawn(at?: { x: number; z: number }): BloomBud | null {
    if (this.live.length >= this.capacity) return null;
    const spot = at ?? this.pickSpot();
    const ground = this.o.groundHeight(spot.x);
    const rest = new Vector3(spot.x, ground + HOVER, spot.z);
    const bud: BloomBud = {
      id: this.nextId++,
      value: this.value,
      source: "sky",
      state: "falling",
      age: 0,
      rest,
      position: rest.clone().add(new Vector3(0, DROP, 0)),
      scale: 0,
      phase: this.random() * Math.PI * 2,
      turn: this.random() < 0.5 ? -1 : 1,
      flight: 0,
      from: new Vector3(),
      to: new Vector3(),
      toScale: 0,
      fromScale: 0,
      moteClock: 0,
    };
    this.live.push(bud);
    this.stats.spawned++;
    this.o.events.emit("bloom:spawned", { id: bud.id, x: rest.x, z: rest.z });
    this.o.audio?.play("budAppear", { pan: this.pan(rest.x), volume: 0.8 });
    return bud;
  }

  /** The collectable bud nearest a pointer ray (within a forgiving radius), if any. */
  pick(ray: Ray): BloomBud | null {
    let best: BloomBud | null = null;
    let bestScore = Infinity;
    for (const bud of this.live) {
      if (!this.isCollectable(bud) || bud.scale < BUD_SCALE * 0.25) continue;
      const r = HIT_RADIUS * (bud.scale / BUD_SCALE);
      const score = ray.distanceSqToPoint(bud.position) / (r * r);
      if (score <= 1 && score < bestScore) {
        bestScore = score;
        best = bud;
      }
    }
    return best;
  }

  /** Collects whatever bud a pointer ray touches. Returns true if one was collected. */
  collectAlong(ray: Ray): boolean {
    const bud = this.pick(ray);
    return bud ? this.collect(bud) : false;
  }

  /** Collects the bud hovering nearest a lawn point (keyboard play). */
  collectNear(x: number, z: number, radius: number): boolean {
    let best: BloomBud | null = null;
    let bestD = radius * radius;
    for (const bud of this.live) {
      if (!this.isCollectable(bud)) continue;
      const d = (bud.position.x - x) ** 2 + (bud.position.z - z) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = bud;
      }
    }
    return best ? this.collect(best) : false;
  }

  /**
   * Starts a bud's flight to the counter. Its energy is banked when it
   * arrives. A bud can only be collected once.
   */
  collect(bud: BloomBud): boolean {
    if (!this.isCollectable(bud)) return false;
    bud.state = "flying";
    bud.flight = 0;
    bud.from.copy(bud.position);
    bud.fromScale = Math.max(bud.scale, BUD_SCALE * 0.5);
    const target = this.o.counterTarget?.() ?? null;
    if (target) {
      bud.to.copy(target.position);
      bud.toScale = Math.max(0.01, target.size / BUD_HEIGHT);
    } else {
      bud.to.copy(bud.position).add(_v.set(0, FALLBACK_RISE, 0));
      bud.toScale = 0.01;
    }
    this.stats.collected++;
    this.burst(bud.position, bud.scale);
    this.o.events.emit("bloom:collected", { id: bud.id, value: bud.value });
    this.o.audio?.play("collect", { pan: this.pan(bud.position.x) });
    return true;
  }

  /**
   * A bud released by a plant: it pops out at `origin` (the plant's release
   * point), hops in a little arc and settles to hover beside the plant. Never
   * lost to the capacity limit: if the lawn is full, the oldest bud is
   * banked for the player to make room.
   */
  release(origin: Vector3, options: ReleaseOptions = {}): BloomBud {
    this.makeRoom();
    const near = options.near ?? { x: origin.x, z: origin.z };
    const spot = this.pickSpotNear(near.x, near.z);
    const rest = new Vector3(spot.x, this.o.groundHeight(spot.x) + POP_HOVER, spot.z);
    const bud: BloomBud = {
      id: this.nextId++,
      value: options.value ?? this.value,
      source: "plant",
      state: "popping",
      age: 0,
      rest,
      position: origin.clone(),
      scale: 0,
      phase: this.random() * Math.PI * 2,
      turn: this.random() < 0.5 ? -1 : 1,
      flight: 0,
      from: origin.clone(),
      to: new Vector3(),
      toScale: 0,
      fromScale: 0,
      moteClock: 0,
    };
    this.live.push(bud);
    this.stats.spawned++;
    this.stats.released++;
    this.o.events.emit("bloom:spawned", { id: bud.id, x: rest.x, z: rest.z });
    return bud;
  }

  /** Banks the oldest bud straight away if every slot is taken. */
  private makeRoom(): void {
    if (this.live.length < this.capacity) return;
    const oldest = this.live.find((b) => b.state !== "flying") ?? this.live[0];
    if (!oldest) return;
    this.stats.overflow++;
    this.burst(oldest.position, oldest.scale);
    this.bank(oldest);
  }

  /** Sends every bud on the lawn to the counter (e.g. when a level is won). */
  collectAll(): number {
    let n = 0;
    for (const bud of [...this.live]) if (this.collect(bud)) n++;
    return n;
  }

  /**
   * Empties the lawn for a fresh start: every bud vanishes without being
   * banked (the bank is reset separately) and the sky's clock starts over.
   */
  reset(settings: BloomBudSettings = {}): void {
    const interval = settings.interval ?? this.settings.interval;
    this.settings = { interval, firstDelay: settings.firstDelay ?? interval };
    this.spawnClock = -this.settings.firstDelay;
    this.live.length = 0;
    this.motes.clear();
    this.confetti.clear();
    for (const key of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[key] = 0;
    this.write();
  }

  /** Removes every bud; energy already collected (in flight) is banked straight away. */
  clear(): void {
    for (const bud of [...this.live]) {
      if (bud.state === "flying") this.bank(bud);
    }
    this.live.length = 0;
    this.motes.clear();
    this.confetti.clear();
    this.write();
  }

  update(dt: number): void {
    this.time += dt;
    this.spawnClock += dt;
    // Frame-rate independent: a long frame can owe more than one bud.
    while (this.spawnClock >= 0) {
      this.spawnClock -= this.interval;
      this.spawn();
    }
    for (const bud of [...this.live]) {
      bud.age += dt;
      if (bud.state === "flying") this.fly(bud, dt);
      else this.hover(bud, dt);
    }
    this.motes.update(dt);
    this.confetti.update(dt);
    this.write();
  }

  private hover(bud: BloomBud, dt: number): void {
    const life = this.lifetime;
    if (bud.age >= life) {
      this.remove(bud);
      this.stats.expired++;
      this.o.events.emit("bloom:expired", { id: bud.id });
      return;
    }
    const m = this.motion;
    if (bud.state === "popping") {
      this.pop(bud, dt);
      return;
    }
    const fall = bud.source === "plant" ? 1 : Math.min(1, bud.age / FALL);
    if (bud.state === "falling" && fall >= 1) bud.state = "floating";
    // Drift down like a seed on the breeze, swaying, then bob in place.
    const ease = easeOutCubic(fall);
    const sway = (1 - ease) * 0.55;
    // Released buds ease into their bob from the moment they land.
    const settle = bud.source === "plant" ? smooth(Math.min(1, (bud.age - POP) / 0.6)) : smooth(fall);
    const bob = Math.sin(this.time * 2.1 + bud.phase) * 0.09 * m * settle;
    bud.position.set(
      bud.rest.x + Math.sin(bud.age * 2.4 + bud.phase) * sway,
      bud.rest.y + DROP * (1 - ease) + bob,
      bud.rest.z + Math.cos(bud.age * 1.9 + bud.phase) * sway * 0.5,
    );
    const grow = easeOutCubic(Math.min(1, bud.age / 0.45));
    const vanish = Math.min(1, Math.max(0, (bud.age - (life - VANISH)) / VANISH));
    if (vanish > 0 && bud.age - dt < life - VANISH) this.fade(bud);
    bud.scale = BUD_SCALE * grow * (1 - easeOutCubic(vanish)) * (1 + Math.sin(this.time * 3.2 + bud.phase) * 0.025 * m);
    // Pollen motes rising off it.
    bud.moteClock += dt;
    const every = m > 0 ? 0.15 : 0.4;
    while (bud.moteClock >= every) {
      bud.moteClock -= every;
      if (vanish < 0.5) this.mote(bud);
    }
  }

  /** A released bud's hop: out of the plant, up in an arc, a little bounce as it settles. */
  private pop(bud: BloomBud, dt: number): void {
    const t = Math.min(1, bud.age / POP);
    const k = easeOutCubic(t);
    const apex = Math.max(bud.from.y, bud.rest.y) + 0.75;
    // Quadratic arc through a high middle point.
    const u = 1 - k;
    const midY = 2 * apex - (bud.from.y + bud.rest.y) / 2;
    bud.position.set(
      bud.from.x + (bud.rest.x - bud.from.x) * k,
      u * u * bud.from.y + 2 * u * k * midY + k * k * bud.rest.y,
      bud.from.z + (bud.rest.z - bud.from.z) * k,
    );
    const grow = Math.min(1, t / 0.55);
    // Pops out small, swells past full size, settles.
    bud.scale = BUD_SCALE * (0.2 + 0.8 * easeOutBack(grow, 2.2));
    if (t >= 1) {
      bud.state = "floating";
      bud.position.copy(bud.rest);
      bud.scale = BUD_SCALE;
    }
    bud.moteClock += dt;
    while (bud.moteClock >= 0.05) {
      bud.moteClock -= 0.05;
      this.mote(bud);
    }
  }

  private fly(bud: BloomBud, dt: number): void {
    bud.flight += dt;
    const t = Math.min(1, bud.flight / FLY);
    // Ease in: a moment to pop, then an accelerating swoop into the counter.
    const k = t * t * (2.2 - 1.2 * t);
    const pop = t < 0.22 ? 1 + Math.sin((Math.PI * t) / 0.22) * 0.35 : 1;
    const swell = 1 + Math.sin(Math.PI * k) * 0.15;
    const camera = this.o.camera;
    if (camera) {
      // Plan the path on screen (a hop up, then a curve into the counter) and
      // ease the depth separately, so the bud visibly heads for the counter the
      // whole way instead of lingering and then rushing at the camera.
      camera.getWorldDirection(_fwd);
      _n0.copy(bud.from).project(camera).setZ(0);
      _n1.copy(bud.to).project(camera).setZ(0);
      const z0 = Math.max(0.5, _v.copy(bud.from).sub(camera.position).dot(_fwd));
      const z1 = Math.max(0.5, _v.copy(bud.to).sub(camera.position).dot(_fwd));
      _a.set(_n0.x, _n0.y + 0.3, 0);
      _b.set(_n0.x + (_n1.x - _n0.x) * 0.55, _n0.y + (_n1.y - _n0.y) * 0.55 + 0.12, 0);
      bezier(_ndc, _n0, _a, _b, _n1, k);
      const depth = z0 + (z1 - z0) * k;
      _v.set(_ndc.x, _ndc.y, 0.5).unproject(camera).sub(camera.position).normalize();
      bud.position.copy(camera.position).addScaledVector(_v, depth / Math.max(0.05, _v.dot(_fwd)));
      // Size on screen moves smoothly from the bud's to the icon's.
      const apparent = (bud.fromScale / z0) * (1 - k) + (bud.toScale / z1) * k;
      bud.scale = apparent * depth * pop * swell;
    } else {
      _a.copy(bud.from).add(_v.set(0, 1.6, 0));
      _b.copy(bud.from).lerp(bud.to, 0.55).add(_v.set(0, 1.2, 0));
      bezier(bud.position, bud.from, _a, _b, bud.to, k);
      bud.scale = (bud.fromScale * (1 - k) + bud.toScale * k) * pop * swell;
    }
    bud.moteClock += dt;
    while (bud.moteClock >= 0.035) {
      bud.moteClock -= 0.035;
      this.motes.emit({
        position: bud.position,
        velocity: _v.set((this.random() - 0.5) * 0.6, (this.random() - 0.5) * 0.6, (this.random() - 0.5) * 0.6),
        color: this.random() < 0.5 ? 0xfff2a0 : 0xd9f58a,
        size: (0.03 + this.random() * 0.03) * Math.max(0.35, bud.scale / BUD_SCALE),
        life: 0.3 + this.random() * 0.15,
      });
    }
    if (t >= 1) this.bank(bud);
  }

  private bank(bud: BloomBud): void {
    this.remove(bud);
    this.stats.banked++;
    this.o.bank.earn(bud.value, "collect");
    this.o.events.emit("bloom:banked", { id: bud.id, value: bud.value });
    this.o.audio?.play("energyIn");
  }

  private remove(bud: BloomBud): void {
    const i = this.live.indexOf(bud);
    if (i >= 0) this.live.splice(i, 1);
  }

  private pan(x: number): number {
    const { minX, maxX } = this.o.area;
    return Math.max(-0.7, Math.min(0.7, ((x - (minX + maxX) / 2) / (maxX - minX)) * 1.4));
  }

  /** A free spot over the lawn, away from other buds. */
  private pickSpot(): { x: number; z: number } {
    const { minX, maxX, minZ, maxZ } = this.o.area;
    let best = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
    let bestD = -1;
    for (let i = 0; i < 8; i++) {
      const x = minX + 0.9 + this.random() * (maxX - minX - 1.8);
      const z = minZ + 0.8 + this.random() * (maxZ - minZ - 1.6);
      let d = Infinity;
      for (const other of this.live) {
        if (other.state !== "flying") d = Math.min(d, (other.rest.x - x) ** 2 + (other.rest.z - z) ** 2);
      }
      if (d > bestD) {
        bestD = d;
        best = { x, z };
      }
      if (d >= 9) break; // comfortably clear of every other bud
    }
    return best;
  }

  /**
   * A spot in front of a plant (towards the player, a little down the lane),
   * so the bud hovers over the plant's feet without hiding its face. Falls
   * back to the other side, then behind, when other buds are already there.
   */
  private pickSpotNear(x: number, z: number): { x: number; z: number } {
    const { minX, maxX, minZ, maxZ } = this.o.area;
    const jitter = () => (this.random() - 0.5) * 0.3;
    const candidates = [
      { x: x + 0.3 + jitter(), z: z + 0.8 + jitter() * 0.5 },
      { x: x - 0.35 + jitter(), z: z + 0.75 + jitter() * 0.5 },
      { x: x + 0.75 + jitter(), z: z + 0.2 + jitter() * 0.5 },
      { x: x - 0.7 + jitter(), z: z + 0.2 + jitter() * 0.5 },
    ];
    let best = candidates[0]!;
    let bestD = -1;
    for (const c of candidates) {
      c.x = Math.min(maxX - 0.4, Math.max(minX + 0.4, c.x));
      c.z = Math.min(maxZ - 0.3, Math.max(minZ + 0.3, c.z));
      let d = Infinity;
      for (const other of this.live) {
        if (other.state !== "flying") d = Math.min(d, (other.rest.x - c.x) ** 2 + (other.rest.z - c.z) ** 2);
      }
      if (d > bestD) {
        bestD = d;
        best = c;
      }
      if (d >= 0.5) break; // clear of every other bud
    }
    return best;
  }

  private mote(bud: BloomBud): void {
    const r = 0.45 * bud.scale;
    this.motes.emit({
      position: _p.set(
        bud.position.x + (this.random() - 0.5) * 2 * r,
        bud.position.y + (this.random() - 0.3) * r,
        bud.position.z + (this.random() - 0.5) * 2 * r,
      ),
      velocity: _v.set((this.random() - 0.5) * 0.3, 0.35 + this.random() * 0.3, (this.random() - 0.5) * 0.3),
      color: [0xffe873, 0xdcf27a, 0xffd04a][Math.floor(this.random() * 3)]!,
      size: 0.022 + this.random() * 0.022,
      life: 1.1 + this.random() * 0.6,
      gravity: -0.12,
      drag: 0.5,
    });
  }

  /** The pop when a bud is grabbed: a ring of sparkles and a few loose petals. */
  private burst(at: Vector3, scale: number): void {
    const k = Math.max(0.5, scale / BUD_SCALE);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + this.random() * 0.3;
      const up = (this.random() - 0.3) * 2;
      this.motes.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * (2 + this.random() * 1.4), up, Math.sin(a) * (2 + this.random() * 1.4)),
        color: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xfff0a0 : 0xdaf78f,
        size: (0.045 + this.random() * 0.035) * k,
        life: 0.35 + this.random() * 0.25,
        drag: 3,
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + this.random();
      this.confetti.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * 1.5, 1 + this.random() * 1.4, Math.sin(a) * 1.5),
        color: 0xffffff,
        size: 0.75 * k,
        life: 0.7 + this.random() * 0.3,
        gravity: 2.5,
        drag: 2.2,
        spin: 10,
      });
    }
  }

  /** An uncollected bud letting go: its petals flutter down and the light fades. */
  private fade(bud: BloomBud): void {
    const floor = this.o.groundHeight(bud.position.x) + 0.02;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + this.random();
      this.confetti.emit({
        position: _p.copy(bud.position).add(_v.set(Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2)),
        velocity: _v.set(Math.cos(a) * 0.7, 0.4 + this.random() * 0.5, Math.sin(a) * 0.7),
        color: 0xf2f0d8,
        size: 0.7,
        life: 1 + this.random() * 0.4,
        gravity: 1.2,
        drag: 1.8,
        spin: 6,
        floor,
        endSize: 0.4,
      });
    }
    for (let i = 0; i < 8; i++) this.mote(bud);
  }

  private write(): void {
    const camera = this.o.camera;
    const life = this.lifetime;
    let n = 0;
    let np = 0;
    for (const bud of this.live) {
      const s = bud.scale;
      if (s <= 1e-3) continue;
      const m = this.motion;
      const flying = bud.state === "flying";
      const ft = flying ? Math.min(1, bud.flight / FLY) : 0;
      const spin = this.time * (0.8 + ft * 9) * bud.turn + bud.phase;
      _e.set(Math.sin(this.time * 1.7 + bud.phase) * 0.12 * m, spin, Math.sin(this.time * 1.3 + bud.phase * 2) * 0.1 * m);
      _q.setFromEuler(_e);
      this.bodies.setMatrixAt(n, _m.compose(bud.position, _q, _s.setScalar(s)));

      // Glow: a gentle pulse, a soft blink near the end of its life, a flash when grabbed.
      const pulse = 0.82 + Math.sin(this.time * 2.6 + bud.phase) * 0.12;
      const left = life - bud.age;
      const warn = !flying && left < WARN ? 0.55 + 0.45 * Math.cos((WARN - left) * (5 + (WARN - left) * 2.5)) : 1;
      const flash = flying ? 1 + Math.max(0, 1 - ft * 4) * 0.8 : 1;
      const glow = pulse * warn * flash;
      if (camera) _q2.copy(camera.quaternion);
      else _q2.identity();
      this.halos.setMatrixAt(n, _m.compose(bud.position, _q2, _s.setScalar(s * 2.9 * (0.95 + 0.05 * pulse))));
      this.halos.setColorAt(n, _c.setRGB(0.9 * glow * 0.42, 0.9 * glow * 0.42, 0.4 * glow * 0.42));

      // A pool of light on the lawn under it, brighter as it comes down.
      const ground = this.o.groundHeight(bud.position.x) + 0.03;
      const height = Math.max(0, bud.position.y - ground);
      const near = Math.max(0, 1 - Math.max(0, height - HOVER) / DROP);
      const poolFade = flying ? Math.max(0, 1 - ft * 3) : 1;
      _p.set(bud.position.x, ground, bud.position.z);
      const poolSize = (s / BUD_SCALE) * 2.4 * (0.75 + near * 0.25);
      this.pools.setMatrixAt(n, _m.compose(_p, _flat, _s.set(poolSize, poolSize, 1)));
      const pool = near * near * poolFade * warn * 0.42;
      this.pools.setColorAt(n, _c.setRGB(pool, pool * 0.95, pool * 0.45));
      n++;

      // Loose petals circling the bud; they tighten in as it flies.
      for (let i = 0; i < PETALS; i++) {
        const a = this.time * 0.9 * bud.turn * (0.4 + 0.6 * m) + (i / PETALS) * Math.PI * 2 + bud.phase + ft * 6;
        const r = (0.66 + Math.sin(this.time * 1.4 + i * 2.1) * 0.06 * m) * (1 - ft * 0.55);
        const y = -0.04 + Math.sin(this.time * 1.7 + i * 1.9 + bud.phase) * 0.2 * m;
        _p.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(s).add(bud.position);
        _e.set(0.85 + Math.sin(this.time * 3.1 + i) * 0.35 * m, -a + Math.PI / 2, Math.sin(this.time * 2.3 + i * 1.7) * 0.45 * m);
        _q.setFromEuler(_e);
        this.petals.setMatrixAt(np++, _m.compose(_p, _q, _s.setScalar(s)));
      }
    }
    for (const mesh of [this.bodies, this.halos, this.pools]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.petals.count = np;
    this.petals.instanceMatrix.needsUpdate = true;
    // A slow shared shimmer in the buds' inner light.
    this.bodyMaterial.emissiveIntensity = 0.85 + Math.sin(this.time * 2.2) * 0.25;
  }

  dispose(): void {
    for (const mesh of [this.bodies, this.petals, this.halos, this.pools, this.motes.mesh, this.confetti.mesh]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.live.length = 0;
  }
}
