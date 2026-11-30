import { type Object3D, Vector3 } from "three";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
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
  requestShadowUpdate?: () => void;
  random?: () => number;
}

/** Walkers refresh shadows 15×/s: at walking pace they move ~3 cm between refreshes. */
const SHADOW_INTERVAL = 1 / 15;
/** Model forward is +Z; this walks it towards -X, turned ~20° towards the camera (+Z). */
export const DEFAULT_HEADING = -Math.PI / 2 + 0.35;

/**
 * Spawns enemies at the right side of the lawn and walks them down their
 * lanes to the house on the left.
 *
 * - Movement is `speed × stride × dt`: frame-rate independent, and the gait
 *   is driven by distance walked so feet stay in step.
 * - Each enemy stays exactly on its lane's centre line (Z never changes);
 *   any sway is in the animation, not the path.
 * - At the left boundary the enemy sinks away and is removed.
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
    };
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
      const step = enemy.speed * enemy.model.stride * dt;
      enemy.x -= step;
      enemy.distance += step;
      if (!enemy.reachedHouse && enemy.x <= this.o.exitX) {
        enemy.reachedHouse = true;
        enemy.model.sink();
        this.o.burst?.(new Vector3(enemy.x, this.o.groundHeight(enemy.x, enemy.z), enemy.z));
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
