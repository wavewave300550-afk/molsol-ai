import { Box3, type Object3D, type Raycaster, Vector3 } from "three";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { Health } from "../combat/Health.ts";
import type { CellCoord, GridLayout } from "../grid/GridLayout.ts";
import type { GridModel, TileRecord } from "../grid/GridModel.ts";
import type { PlantRegistry } from "./PlantRegistry.ts";
import type { PlantModel, PlantRejection, PlantSpecies } from "./types.ts";

/** A plant standing on the lawn. */
export interface PlacedPlant {
  readonly id: number;
  readonly species: PlantSpecies;
  readonly tile: TileRecord;
  readonly model: PlantModel;
  /** Heading (radians about Y) that points the plant at its lane's entrance. */
  readonly yaw: number;
  /** World-space pick volumes. */
  readonly hitBoxes: readonly Box3[];
  /** Hidden hit points (never displayed). */
  readonly health: Health;
}

export type PlantResult = { ok: true; plant: PlacedPlant } | { ok: false; reason: PlantRejection };

export interface PlantSystemOptions {
  layout: GridLayout;
  grid: GridModel<PlacedPlant>;
  registry: PlantRegistry;
  /** Scene group the plants live in (`game.layers.defenders`). */
  layer: Object3D;
  events: EventBus<GameEvents>;
  /** Where each lane's enemies come in; plants face these points. */
  lanes: readonly { row: number; entry: Vector3 }[];
  /** Planting dust/soil effect. */
  burst?: (at: Vector3) => void;
  /** Called when plant motion means the shadow map should be redrawn. */
  requestShadowUpdate?: () => void;
}

/** A plant the shovel just dug up: it pops out of the ground and shrinks away (no longer on the lawn). */
interface Uprooting {
  model: PlantModel;
  age: number;
  spin: number;
  baseY: number;
  scale: number;
}

/** How long a dug-up plant takes to pop out and vanish, in seconds. */
export const UPROOT_DURATION = 0.55;

/** How often swaying plants refresh their shadows, in seconds. */
const IDLE_SHADOW_INTERVAL = 1 / 12;
/** Big motions (growing, recoil, flinching, wilting away) refresh up to this often. */
const ACTIVE_SHADOW_INTERVAL = 1 / 30;

/**
 * Owns the plants on the lawn: enforces one plant per tile, builds and places
 * models facing their lane's entrance, picks plants under the pointer, and
 * ticks their animation. Species-agnostic: anything in the registry works.
 * Combat calls `damage`; a defeated plant plays its defeat animation and is
 * then removed, which frees its tile for replanting.
 */
export class PlantSystem implements System {
  private readonly o: PlantSystemOptions;
  private readonly placed: PlacedPlant[] = [];
  private readonly uprooting: Uprooting[] = [];
  private nextId = 1;
  private shadowClock = 0;
  private wasAnimating = false;
  /** 0 disables idle motion for every plant (reduced-motion preference). */
  motion = 1;

  constructor(options: PlantSystemOptions) {
    this.o = options;
  }

  get plants(): readonly PlacedPlant[] {
    return this.placed;
  }

  at(cell: CellCoord): PlacedPlant | null {
    return this.o.layout.inBounds(cell) ? this.o.grid.get(cell) : null;
  }

  /** Why a plant could not go here, or null if it can. */
  check(speciesId: string, cell: CellCoord): PlantRejection | null {
    if (!this.o.registry.get(speciesId)) return "unknown-species";
    if (!this.o.layout.inBounds(cell)) return "off-grid";
    const tile = this.o.grid.tile(cell);
    if (!this.o.grid.isEmpty(cell)) return "occupied";
    if (!tile.plantable) return "not-plantable";
    return null;
  }

  /** Heading that points a plant on this tile at its lane's entrance. */
  facingFor(cell: CellCoord): number {
    const center = this.o.layout.cellCenter(cell);
    const lane = this.o.lanes.find((l) => l.row === cell.row);
    const target = lane?.entry ?? new Vector3(this.o.layout.bounds.maxX + 1, 0, center.z);
    // Models look down +X; rotation.y = θ turns +X towards (cos θ, 0, -sin θ).
    return Math.atan2(-(target.z - center.z), target.x - center.x) || 0; // no -0
  }

  plant(speciesId: string, cell: CellCoord, options: { animate?: boolean; quiet?: boolean } = {}): PlantResult {
    const reason = this.check(speciesId, cell);
    if (reason) {
      const tile = this.o.layout.inBounds(cell) ? this.o.grid.tile(cell) : null;
      this.o.events.emit("plant:rejected", { tile, speciesId, reason });
      return { ok: false, reason };
    }
    const species = this.o.registry.require(speciesId);
    const tile = this.o.grid.tile(cell);
    const model = species.createModel();
    const yaw = this.facingFor(cell);
    model.root.position.set(tile.center.x, tile.center.y, tile.center.z);
    model.root.rotation.y = yaw;
    model.root.scale.setScalar(species.fieldScale ?? 1);
    model.motion = this.motion;
    this.o.layer.add(model.root);
    model.root.updateMatrixWorld(true);
    const hitBoxes = species.hitVolumes.map((b) => b.clone().applyMatrix4(model.root.matrixWorld));
    const health = new Health(species.combat.maxHealth);
    const plant: PlacedPlant = { id: this.nextId++, species, tile, model, yaw, hitBoxes, health };
    this.o.grid.place(cell, plant);
    this.placed.push(plant);
    if (options.animate !== false) {
      model.playPlanting();
      this.o.burst?.(new Vector3(tile.center.x, tile.center.y, tile.center.z));
    } else {
      model.settle();
    }
    this.o.requestShadowUpdate?.();
    // A level's ready-made garden goes in quietly (no planting fanfare).
    if (!options.quiet) this.o.events.emit("plant:placed", { tile, speciesId });
    return { ok: true, plant };
  }

  byId(id: number): PlacedPlant | null {
    return this.placed.find((p) => p.id === id) ?? null;
  }

  /** Standing and able to fight (not defeated). */
  isAlive(plant: PlacedPlant): boolean {
    return !plant.health.dead && this.placed.includes(plant);
  }

  /**
   * Deals damage. A defeated plant takes none (no double counting). At zero
   * health it plays its defeat animation; its tile frees up when that ends.
   * Returns the damage actually taken.
   */
  damage(id: number, amount: number): number {
    const plant = this.byId(id);
    if (!plant || plant.health.dead) return 0;
    const taken = plant.health.damage(amount);
    if (taken <= 0) return 0;
    plant.model.setHealth(plant.health.fraction);
    this.o.events.emit("plant:damaged", { tile: plant.tile, speciesId: plant.species.id, amount: taken });
    if (plant.health.dead) {
      plant.model.die();
      this.o.requestShadowUpdate?.();
      this.o.events.emit("plant:died", { tile: plant.tile, speciesId: plant.species.id });
    } else {
      plant.model.hurt();
    }
    return taken;
  }

  /**
   * A single-use plant used itself up: it stops counting as a living plant
   * (nothing eats or targets it, and it is not "lost") while its burst
   * animation plays; its tile frees up when the model is finished.
   */
  spend(id: number): boolean {
    const plant = this.byId(id);
    if (!plant || plant.health.dead) return false;
    plant.health.damage(plant.health.current);
    if (!plant.model.spent) plant.model.detonate();
    this.o.requestShadowUpdate?.();
    return true;
  }

  /**
   * The shovel: digs a plant up. It leaves the lawn at once (its tile is free
   * and nothing fights it any more) and pops out of the soil with a little
   * spin before vanishing. Returns the plant, or null if the tile was empty
   * or its plant is already on its way out.
   */
  uproot(cell: CellCoord): PlacedPlant | null {
    const plant = this.at(cell);
    if (!plant || plant.health.dead || plant.model.spent) return null;
    this.o.grid.remove(cell);
    this.placed.splice(this.placed.indexOf(plant), 1);
    const root = plant.model.root;
    this.uprooting.push({ model: plant.model, age: 0, spin: Math.random() < 0.5 ? -1 : 1, baseY: root.position.y, scale: root.scale.x });
    this.o.burst?.(new Vector3(plant.tile.center.x, plant.tile.center.y, plant.tile.center.z));
    this.o.requestShadowUpdate?.();
    this.o.events.emit("plant:uprooted", { tile: plant.tile, speciesId: plant.species.id });
    return plant;
  }

  /** Whether the shovel can dig up the plant on a tile (there is one, and it is not already going). */
  canUproot(cell: CellCoord): boolean {
    const plant = this.at(cell);
    return !!plant && !plant.health.dead && !plant.model.spent;
  }

  /** Removes a plant and frees its tile (after a defeat animation; later: selling). */
  remove(cell: CellCoord): PlacedPlant | null {
    const plant = this.at(cell);
    if (!plant) return null;
    this.o.grid.remove(cell);
    this.placed.splice(this.placed.indexOf(plant), 1);
    plant.model.dispose();
    this.o.requestShadowUpdate?.();
    return plant;
  }

  /** Taps a plant: it wiggles and blinks. Returns false if the tile is empty. */
  poke(cell: CellCoord): boolean {
    const plant = this.at(cell);
    if (!plant || plant.health.dead) return false;
    plant.model.poke();
    this.o.events.emit("plant:poked", { tile: plant.tile, speciesId: plant.species.id });
    return true;
  }

  /** The tile of the nearest plant under a pointer ray, if any. */
  pick(raycaster: Raycaster): CellCoord | null {
    let best: PlacedPlant | null = null;
    let bestDistance = Infinity;
    const hit = new Vector3();
    for (const plant of this.placed) {
      for (const box of plant.hitBoxes) {
        if (!raycaster.ray.intersectBox(box, hit)) continue;
        const d = hit.distanceTo(raycaster.ray.origin);
        if (d < bestDistance) {
          bestDistance = d;
          best = plant;
        }
      }
    }
    return best ? { row: best.tile.row, col: best.tile.col } : null;
  }

  update(dt: number, elapsed: number): void {
    let animating = this.updateUprooting(dt, elapsed);
    for (const plant of [...this.placed]) {
      plant.model.motion = this.motion;
      plant.model.update(dt, elapsed);
      animating ||= plant.model.isAnimating;
      // Defeat animation over: clear the tile so something new can grow there.
      if (plant.model.finished) this.remove({ row: plant.tile.row, col: plant.tile.col });
    }
    if (animating && !this.wasAnimating) {
      // A big motion just started: refresh now, then at the active rate.
      this.shadowClock = 0;
      this.o.requestShadowUpdate?.();
    } else if (this.placed.length > 0 && (animating || this.motion > 0)) {
      this.shadowClock += dt;
      if (this.shadowClock >= (animating ? ACTIVE_SHADOW_INTERVAL : IDLE_SHADOW_INTERVAL)) {
        this.shadowClock = 0;
        this.o.requestShadowUpdate?.();
      }
    }
    this.wasAnimating = animating;
  }

  /** Dug-up plants hop out of the soil, spin, shrink and vanish. Returns true while any are moving. */
  private updateUprooting(dt: number, elapsed: number): boolean {
    for (let i = this.uprooting.length - 1; i >= 0; i--) {
      const u = this.uprooting[i]!;
      u.age += dt;
      const t = Math.min(1, u.age / UPROOT_DURATION);
      const root = u.model.root;
      // A quick hop with a stretch, then a shrink into nothing.
      root.position.y = u.baseY + Math.sin(t * Math.PI) * 0.9;
      root.rotation.z = u.spin * t * 0.9;
      const shrink = t < 0.45 ? 1 + Math.sin((t / 0.45) * Math.PI) * 0.12 : 1 - (t - 0.45) / 0.55;
      root.scale.set(u.scale * Math.max(1e-3, shrink * (1 - t * 0.2)), u.scale * Math.max(1e-3, shrink * (1 + t * 0.25)), u.scale * Math.max(1e-3, shrink * (1 - t * 0.2)));
      u.model.update(dt, elapsed);
      if (t >= 1) {
        u.model.dispose();
        this.uprooting.splice(i, 1);
      }
    }
    return this.uprooting.length > 0;
  }

  /** Pulls every plant up at once (a fresh level). */
  clear(): void {
    for (const plant of [...this.placed]) this.remove({ row: plant.tile.row, col: plant.tile.col });
    for (const u of this.uprooting) u.model.dispose();
    this.uprooting.length = 0;
    this.wasAnimating = false;
    this.shadowClock = 0;
  }

  dispose(): void {
    this.clear();
  }
}
