import { type Object3D, Vector3 } from "three";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { Health } from "../combat/Health.ts";
import { damp } from "../utils/math.ts";
import type { EnemyRegistry } from "./EnemyRegistry.ts";
import type { EnemyModel, EnemySpecies } from "./types.ts";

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
    };
    model.onDefeatLanded = (at) => this.o.onDefeatLanded?.(at, enemy);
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
    return { taken, killed: false };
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
      let step = enemy.speed * enemy.model.stride * dt;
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
