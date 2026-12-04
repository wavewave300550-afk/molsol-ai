import { type Object3D, Vector3 } from "three";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { Health } from "../combat/Health.ts";
import { damp } from "../utils/math.ts";
import { SWALLOW_PULL, type SlowEffect } from "../plants/types.ts";
import type { EnemyRegistry } from "./EnemyRegistry.ts";
import type { EnemyModel, EnemySpecies } from "./types.ts";

/** A sticky slow on an enemy: time left and how strong it is. */
export interface SlowStatus {
  left: number;
  speed: number;
  biteInterval: number;
}

/** A leap in progress: from where to where, and its timeline (seconds since it started). */
export interface LeapState {
  readonly fromX: number;
  readonly toX: number;
  readonly takeoff: number;
  readonly air: number;
  readonly recover: number;
  time: number;
  landed: boolean;
}

/** A shove from a shockwave in progress. */
export interface ShoveState {
  /** Seconds the slide lasts, and how far it goes in total. */
  readonly duration: number;
  readonly distance: number;
  time: number;
}

/** Being pulled into a plant's mouth: an arc from `from` to `to`, shrinking away. */
export interface GulpState {
  readonly from: Vector3;
  readonly to: Vector3;
  readonly scale: number;
  time: number;
}

/** An enemy on the lawn. */
export interface ActiveEnemy {
  readonly id: number;
  readonly species: EnemySpecies;
  /** Lane (grid row) it walks down. */
  readonly row: number;
  readonly model: EnemyModel;
  /** World X along the lane (decreases towards the house). */
  x: number;
  /** World Z of its lane's centre line; never changes. */
  readonly z: number;
  /** This individual's walking speed (units per second). */
  readonly speed: number;
  /** Total distance walked, which drives the gait. */
  distance: number;
  reachedHouse: boolean;
  /** Hidden hit points (never displayed). */
  readonly health: Health;
  /**
   * Set by combat: the enemy may not walk past this X this frame (it has
   * reached a plant). null when the way is clear.
   */
  stopX: number | null;
  /** Set by combat while it is standing at a plant and eating it. */
  eating: boolean;
  /** 0 walking heading → 1 squared up to the plant it is eating. */
  turn: number;
  /** Sticky slow, or null. Hits never stack: they only top the time back up. */
  slow: SlowStatus | null;
  /** A leap over a plant in progress (leapers), or null. */
  leap: LeapState | null;
  /** True once it has used its one leap. */
  vaulted: boolean;
  /** Seized by a devouring plant: it can't move, bite or be shot until it is swallowed (or let go). */
  held: boolean;
  /** Being shoved back by a shockwave, or null. */
  shove: ShoveState | null;
  /** Seconds left standing dazed (after a shove). */
  stun: number;
  /** Swallowed whole: being pulled into a mouth (it is removed at the end), or null. */
  gulp: GulpState | null;
}

export interface EnemyDamageResult {
  /** Damage actually taken (0 if it was already defeated). */
  taken: number;
  /** True if this damage defeated it. */
  killed: boolean;
}

export interface EnemySystemOptions {
  registry: EnemyRegistry;
  /** Scene group enemies live in (`game.layers.enemies`). */
  layer: Object3D;
  events: EventBus<GameEvents>;
  /** Lane centre lines. */
  lanes: readonly { row: number; z: number }[];
  /** X where enemies climb out of the ground (right side of the lawn). */
  spawnX: number;
  /** X of the left boundary: walking past it sends the enemy away. */
  exitX: number;
  /** Ground height under a point, so walkers step up onto the raised lawn. */
  groundHeight: (x: number, z: number) => number;
  /**
   * Heading (radians about Y) for walkers. Models face +Z; the default turns
   * them to walk towards -X with a slight turn towards the camera so faces read.
   */
  heading?: number;
  burst?: (at: Vector3) => void;
  /** A defeated enemy hit the ground (dust, a thud). */
  onDefeatLanded?: (at: Vector3, enemy: ActiveEnemy) => void;
  requestShadowUpdate?: () => void;
  random?: () => number;
}

/** Walkers refresh shadows 15×/s: at walking pace they move ~3 cm between refreshes. */
const SHADOW_INTERVAL = 1 / 15;
/** Model forward is +Z; this walks it towards -X, turned ~20° towards the camera (+Z). */
export const DEFAULT_HEADING = -Math.PI / 2 + 0.35;
/** While eating, enemies square up to the plant (just a hint of a turn so faces still read). */
const EATING_HEADING = -Math.PI / 2 + 0.12;

/**
 * Spawns enemies at the right side of the lawn and walks them down their
 * lanes to the house on the left.
 *
 * - Movement is `speed × stride × dt`: frame-rate independent, and the gait
 *   is driven by distance walked so feet stay in step.
 * - Each enemy stays exactly on its lane's centre line (Z never changes);
 *   any sway is in the animation, not the path.
 * - At the left boundary the enemy sinks away and is removed.
 * - Combat sets `stopX`/`eating` (blocked by a plant) and calls `damage`;
 *   defeated enemies play their defeat animation, then are removed.
 *
 * Species-agnostic: anything in the registry can be spawned.
 */
export class EnemySystem implements System {
  private readonly o: EnemySystemOptions;
  private readonly active: ActiveEnemy[] = [];
  private nextId = 1;
  private shadowClock = 0;
  private readonly random: () => number;
  /** 0 calms idle flourishes for every enemy (reduced-motion preference). */
  motion = 1;
  /**
   * What an enemy does at the house end of its lane: sink away (a sandbox),
   * or keep shambling on towards the door (in a level, where it means defeat).
   */
  sinkAtHouse = true;

  constructor(options: EnemySystemOptions) {
    this.o = options;
    this.random = options.random ?? Math.random;
  }

  get enemies(): readonly ActiveEnemy[] {
    return this.active;
  }

  /** Spawns one enemy, in the given lane or a random one that isn't crowded at the spawn point. */
  spawn(speciesId: string, row?: number): ActiveEnemy | null {
    const species = this.o.registry.get(speciesId);
    if (!species) return null;
    const lane = row !== undefined ? this.o.lanes.find((l) => l.row === row) : this.pickLane();
    if (!lane) return null;
    const model = species.createModel();
    const jitter = species.speedJitter ?? 0;
    const enemy: ActiveEnemy = {
      id: this.nextId++,
      species,
      row: lane.row,
      model,
      x: this.o.spawnX,
      z: lane.z,
      speed: species.speed * (1 + (this.random() * 2 - 1) * jitter),
      distance: this.random() * 3,
      reachedHouse: false,
      health: new Health(species.combat.maxHealth),
      stopX: null,
      eating: false,
      turn: 0,
      slow: null,
      leap: null,
      vaulted: false,
      held: false,
      shove: null,
      stun: 0,
      gulp: null,
    };
    model.onDefeatLanded = (at) => this.o.onDefeatLanded?.(at, enemy);
    model.onStep = (at, stomp) => {
      if (this.isActive(enemy)) this.o.events.emit("enemy:step", { id: enemy.id, speciesId: species.id, x: at.x, stomp });
    };
    model.onDrop = (item, at) => this.o.events.emit("enemy:dropped", { id: enemy.id, speciesId: species.id, item, x: at.x });
    model.root.rotation.y = this.o.heading ?? DEFAULT_HEADING;
    model.root.scale.setScalar(species.fieldScale ?? 1);
    model.motion = this.motion;
    this.place(enemy);
    model.rise();
    this.o.layer.add(model.root);
    this.active.push(enemy);
    this.o.burst?.(new Vector3(enemy.x, this.o.groundHeight(enemy.x, enemy.z), enemy.z));
    this.o.requestShadowUpdate?.();
    this.o.events.emit("enemy:spawned", { id: enemy.id, speciesId, row: enemy.row });
    return enemy;
  }

  /** One enemy in every lane. */
  spawnEveryLane(speciesId: string): ActiveEnemy[] {
    return this.o.lanes.map((l) => this.spawn(speciesId, l.row)).filter((e): e is ActiveEnemy => !!e);
  }

  get(id: number): ActiveEnemy | null {
    return this.active.find((e) => e.id === id) ?? null;
  }

  /** Alive and in play (not defeated, not leaving at the house). */
  isActive(enemy: ActiveEnemy): boolean {
    return !enemy.health.dead && !enemy.reachedHouse && enemy.model.phase !== "gone";
  }

  /**
   * Deals damage. Defeated or departing enemies take none (so a hit can never
   * count twice). At zero health the enemy plays its defeat animation and is
   * removed when it ends.
   */
  damage(id: number, amount: number): EnemyDamageResult {
    const enemy = this.get(id);
    if (!enemy || !this.isActive(enemy)) return { taken: 0, killed: false };
    const taken = enemy.health.damage(amount);
    if (taken <= 0) return { taken: 0, killed: false };
    enemy.model.setHealth(enemy.health.fraction);
    this.o.events.emit("enemy:damaged", { id, row: enemy.row, amount: taken });
    if (enemy.health.dead) {
      enemy.stopX = null;
      enemy.eating = false;
      enemy.model.setEating(false);
      enemy.model.die();
      this.o.requestShadowUpdate?.();
      this.o.events.emit("enemy:died", { id, speciesId: enemy.species.id, row: enemy.row });
      return { taken, killed: true };
    }
    enemy.model.hit();
    this.checkRage(enemy);
    return { taken, killed: false };
  }

  /**
   * Can a plant's shot hit it, and should plants aim at it, right now? Alive,
   * in play, out of the ground and not already in a devourer's grip.
   */
  canBeHit(enemy: ActiveEnemy): boolean {
    return this.isActive(enemy) && enemy.model.targetable && !enemy.held;
  }

  /** Busy with something other than walking and eating: leaping, shoved, dazed or held. */
  isBusy(enemy: ActiveEnemy): boolean {
    return !!enemy.leap || !!enemy.shove || enemy.stun > 0 || enemy.held || !!enemy.gulp;
  }

  /**
   * A leaper jumps over the plant in its way, landing at `toX` (only once,
   * and only for species that leap). `height` is the plant's height, so the
   * arc clears it. Returns false if it can't (or already did).
   */
  vault(id: number, toX: number, height: number, over: string): boolean {
    const enemy = this.get(id);
    if (!enemy || !this.isActive(enemy) || enemy.vaulted || enemy.leap || !enemy.species.vault || this.isBusy(enemy)) return false;
    const distance = Math.max(0.5, enemy.x - toX);
    const timeline = enemy.model.vault(distance, height);
    if (timeline.air <= 0) return false;
    enemy.leap = { fromX: enemy.x, toX: enemy.x - distance, takeoff: timeline.takeoff, air: timeline.air, recover: timeline.recover, time: 0, landed: false };
    enemy.vaulted = true;
    enemy.stopX = null;
    enemy.eating = false;
    enemy.model.setEating(false);
    this.o.requestShadowUpdate?.();
    this.o.events.emit("enemy:vaulted", { id, speciesId: enemy.species.id, row: enemy.row, x: enemy.x, over });
    return true;
  }

  /** Shoved back by a shockwave: slides `distance` towards where it came from, then stands dazed for `stun` seconds. */
  knockback(id: number, distance: number, stun: number): boolean {
    const enemy = this.get(id);
    if (!enemy || !this.isActive(enemy) || enemy.leap || enemy.held || enemy.gulp || enemy.model.phase !== "walking") return false;
    // Never shoved back off the lawn.
    const room = Math.max(0, this.o.spawnX - 0.4 - enemy.x);
    enemy.shove = { duration: 0.3, distance: Math.min(distance, room), time: 0 };
    enemy.stun = Math.max(enemy.stun, 0.3 + stun);
    enemy.stopX = null;
    enemy.eating = false;
    enemy.model.setEating(false);
    enemy.model.knockback(0.3 + stun);
    this.o.requestShadowUpdate?.();
    this.o.events.emit("enemy:pushed", { id, speciesId: enemy.species.id, row: enemy.row, x: enemy.x });
    return true;
  }

  /** Seized by a devouring plant (it freezes, can't bite and can't be shot), or let go again. */
  hold(id: number, held = true): boolean {
    const enemy = this.get(id);
    if (!enemy) return false;
    if (held && (!this.isActive(enemy) || enemy.leap || enemy.gulp)) return false;
    enemy.held = held;
    if (held) {
      enemy.stopX = enemy.x;
      enemy.eating = false;
      enemy.model.setEating(false);
    }
    return true;
  }

  /**
   * Swallowed whole: it is defeated on the spot, flails, and is pulled into
   * `mouth` (world position) over `SWALLOW_PULL` seconds, shrinking away.
   */
  swallow(id: number, mouth: Vector3): boolean {
    const enemy = this.get(id);
    if (!enemy || !this.isActive(enemy)) return false;
    enemy.health.damage(enemy.health.current);
    enemy.held = false;
    enemy.leap = null;
    enemy.shove = null;
    enemy.slow = null;
    enemy.stopX = null;
    enemy.eating = false;
    enemy.model.setEating(false);
    enemy.model.setHealth(0);
    enemy.model.swallowed();
    enemy.gulp = { from: enemy.model.root.position.clone(), to: mouth.clone(), scale: enemy.model.root.scale.x, time: 0 };
    this.o.requestShadowUpdate?.();
    this.o.events.emit("enemy:died", { id, speciesId: enemy.species.id, row: enemy.row, cause: "swallowed" });
    return true;
  }

  /** Species with a rage snap once their health drops to the threshold: a tantrum, then faster for good. */
  private checkRage(enemy: ActiveEnemy): void {
    const rage = enemy.species.rage;
    if (!rage || enemy.model.enraged || enemy.health.fraction > rage.threshold) return;
    const tantrum = enemy.model.enrage();
    if (tantrum <= 0 && !enemy.model.enraged) return;
    this.o.requestShadowUpdate?.();
    this.o.events.emit("enemy:enraged", { id: enemy.id, speciesId: enemy.species.id, row: enemy.row, x: enemy.x, tantrum });
  }

  /**
   * Sticky slow. It never stacks: an enemy that is already slowed just has its
   * time topped back up to the effect's duration (the strongest effect wins).
   * Returns false if the enemy can't be slowed (defeated, leaving).
   */
  applySlow(id: number, effect: SlowEffect): boolean {
    const enemy = this.get(id);
    if (!enemy || !this.isActive(enemy)) return false;
    const fresh = !enemy.slow;
    if (enemy.slow) {
      enemy.slow.left = Math.max(enemy.slow.left, effect.duration);
      enemy.slow.speed = Math.min(enemy.slow.speed, effect.speed);
      enemy.slow.biteInterval = Math.max(enemy.slow.biteInterval, effect.biteInterval);
    } else {
      enemy.slow = { left: effect.duration, speed: effect.speed, biteInterval: effect.biteInterval };
    }
    this.syncTempo(enemy);
    this.o.events.emit("enemy:slowed", { id, row: enemy.row, fresh });
    return true;
  }

  /** Walking speed multiplier right now (rage × sticky slow). */
  speedScale(enemy: ActiveEnemy): number {
    let k = 1;
    if (enemy.model.enraged && enemy.species.rage) k *= enemy.species.rage.speed;
    if (enemy.slow) k *= enemy.slow.speed;
    return k;
  }

  /** Multiplier on the time between bites right now (rage × sticky slow). */
  biteScale(enemy: ActiveEnemy): number {
    let k = 1;
    if (enemy.model.enraged && enemy.species.rage) k *= enemy.species.rage.biteInterval;
    if (enemy.slow) k *= enemy.slow.biteInterval;
    return k;
  }

  private syncTempo(enemy: ActiveEnemy): void {
    enemy.model.tempo = 1 / this.biteScale(enemy);
    // The goo shows fully until its last half second, then dries off.
    enemy.model.sticky = enemy.slow ? Math.min(1, enemy.slow.left / 0.5) : 0;
  }

  remove(id: number): boolean {
    const i = this.active.findIndex((e) => e.id === id);
    if (i < 0) return false;
    const [enemy] = this.active.splice(i, 1);
    enemy!.model.dispose();
    this.o.requestShadowUpdate?.();
    this.o.events.emit("enemy:removed", { id: enemy!.id, speciesId: enemy!.species.id, row: enemy!.row });
    return true;
  }

  clear(): void {
    for (const e of [...this.active]) this.remove(e.id);
  }

  update(dt: number, elapsed: number): void {
    for (const enemy of [...this.active]) {
      if (enemy.gulp) {
        this.updateGulp(enemy, dt, elapsed);
        continue;
      }
      if (enemy.slow) {
        enemy.slow.left -= dt;
        if (enemy.slow.left <= 0 || enemy.health.dead) enemy.slow = null;
      }
      this.syncTempo(enemy);
      if (enemy.leap) this.updateLeap(enemy, enemy.leap, dt);
      if (enemy.shove) {
        const s = enemy.shove;
        const before = s.time;
        s.time = Math.min(s.duration, s.time + dt);
        // Fast at first, easing to a stop.
        const ease = (t: number) => 1 - Math.pow(1 - t / s.duration, 2);
        enemy.x += s.distance * (ease(s.time) - ease(before));
        if (s.time >= s.duration) enemy.shove = null;
      }
      enemy.stun = Math.max(0, enemy.stun - dt);
      const walking = !enemy.leap && !enemy.shove && enemy.stun <= 0 && !enemy.held;
      let step = walking ? enemy.speed * this.speedScale(enemy) * enemy.model.stride * dt : 0;
      // Never walk through a plant, however long the frame.
      if (enemy.stopX !== null) step = Math.max(0, Math.min(step, enemy.x - enemy.stopX));
      enemy.x -= step;
      enemy.distance += step;
      enemy.turn = damp(enemy.turn, enemy.eating ? 1 : 0, 5, dt);
      const heading = this.o.heading ?? DEFAULT_HEADING;
      enemy.model.root.rotation.y = heading + (EATING_HEADING - heading) * enemy.turn;
      if (!enemy.reachedHouse && !enemy.health.dead && enemy.x <= this.o.exitX) {
        enemy.reachedHouse = true;
        if (this.sinkAtHouse) {
          enemy.model.sink();
          this.o.burst?.(new Vector3(enemy.x, this.o.groundHeight(enemy.x, enemy.z), enemy.z));
        }
        this.o.events.emit("enemy:reachedHouse", { id: enemy.id, speciesId: enemy.species.id, row: enemy.row });
      }
      enemy.model.motion = this.motion;
      if (enemy.gulp) continue;
      this.place(enemy);
      enemy.model.update(dt, elapsed, enemy.distance);
      if (enemy.model.phase === "gone") this.remove(enemy.id);
    }
    if (this.active.length > 0) {
      this.shadowClock += dt;
      if (this.shadowClock >= SHADOW_INTERVAL) {
        this.shadowClock = 0;
        this.o.requestShadowUpdate?.();
      }
    }
  }

  dispose(): void {
    this.clear();
  }

  /** Moves a leaper along its arc's ground track (the model draws the height), and lands it. */
  private updateLeap(enemy: ActiveEnemy, leap: LeapState, dt: number): void {
    if (enemy.health.dead) {
      enemy.leap = null;
      return;
    }
    leap.time += dt;
    const u = Math.min(1, Math.max(0, (leap.time - leap.takeoff) / leap.air));
    enemy.x = leap.fromX + (leap.toX - leap.fromX) * u;
    if (!leap.landed && leap.time >= leap.takeoff + leap.air) {
      leap.landed = true;
      this.o.burst?.(new Vector3(enemy.x, this.o.groundHeight(enemy.x, enemy.z), enemy.z));
      this.o.events.emit("enemy:landed", { id: enemy.id, speciesId: enemy.species.id, row: enemy.row, x: enemy.x });
    }
    if (leap.time >= leap.takeoff + leap.air + leap.recover) enemy.leap = null;
  }

  /** Pulled along an arc into a plant's mouth, spinning and shrinking, then gone. */
  private updateGulp(enemy: ActiveEnemy, dt: number, elapsed: number): void {
    const g = enemy.gulp!;
    g.time += dt;
    const k = Math.min(1, g.time / SWALLOW_PULL);
    const ease = k * k * (3 - 2 * k);
    const root = enemy.model.root;
    root.position.lerpVectors(g.from, g.to, ease);
    root.position.y += Math.sin(k * Math.PI) * 0.9;
    root.scale.setScalar(Math.max(0.02, g.scale * (1 - 0.92 * Math.pow(k, 1.4))));
    root.rotation.z = -k * 2.2;
    enemy.model.update(dt, elapsed, enemy.distance);
    if (k >= 1) this.remove(enemy.id);
  }

  private place(enemy: ActiveEnemy): void {
    enemy.model.root.position.set(enemy.x, this.o.groundHeight(enemy.x, enemy.z), enemy.z);
  }

  private pickLane(): { row: number; z: number } | undefined {
    const lanes = this.o.lanes;
    const clear = lanes.filter((l) => !this.active.some((e) => e.row === l.row && Math.abs(e.x - this.o.spawnX) < 2.5));
    const pool = clear.length > 0 ? clear : lanes;
    return pool[Math.floor(this.random() * pool.length) % pool.length];
  }
}
