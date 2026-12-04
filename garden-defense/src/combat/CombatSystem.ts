import { Vector3 } from "three";
import type { AudioEngine } from "../audio/AudioEngine.ts";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { CombatEffects } from "../effects/CombatEffects.ts";
import type { ActiveEnemy, EnemySystem } from "../enemies/EnemySystem.ts";
import type { PlacedPlant, PlantSystem } from "../plants/PlantSystem.ts";
import { SWALLOW_PULL } from "../plants/types.ts";
import type { Projectile, ProjectileSystem } from "./ProjectileSystem.ts";

export interface CombatSystemOptions {
  plants: PlantSystem;
  enemies: EnemySystem;
  projectiles: ProjectileSystem;
  events: EventBus<GameEvents>;
  /** Plants only open fire on enemies at or left of this X (on the lawn or just past it). */
  rangeMaxX: number;
  /** Lane centre lines (Z) by row. */
  laneZ: (row: number) => number;
  groundHeight: (x: number) => number;
  /** Tile size in world units (burst reach is measured in tiles). */
  tileSize?: number;
  effects?: CombatEffects;
  /** The burst plant's explosion (seeds, petals, flash, shock ring). */
  burstEffects?: { burst(at: Vector3, floor: number, reach: number): void };
  /** A shy plant's shockwave rings across the grass. */
  shockwaves?: { wave(at: Vector3, floor: number, reach: number): void };
  audio?: AudioEngine;
}

interface ShooterState {
  /** Seconds until the plant may fire again (≤ 0: ready). */
  cooldown: number;
  /** Seconds until the seed being wound up leaves the nozzle, or null. */
  pendingShot: number | null;
}

interface BursterState {
  /** Seconds until the lit fuse bursts, or null while waiting. */
  fuse: number | null;
}

/** A devouring plant's cycle: waiting → lunging at a zombie → digesting it → burping → waiting. */
interface DevourerState {
  phase: "ready" | "lunge" | "digest" | "burp";
  /** Seconds left in the current phase. */
  timer: number;
  /** The zombie being lunged at. */
  prey: number | null;
  /** The zombie just swallowed, while it is still flying into the mouth. */
  meal: number | null;
}

/** A shy plant's shield: seconds of shield left, and until it can fold up again. */
interface ShieldState {
  shield: number;
  recharge: number;
}

interface BiterState {
  cooldown: number;
  /** The plant it is standing at and eating, if any. */
  blockedBy: number | null;
  /** A bite in progress: seconds until the jaws close, and on which plant. */
  pendingBite: { timer: number; plantId: number } | null;
}

/** Enemies stop when their position is within this of their eating spot. */
const CONTACT_SLOP = 0.02;
/** A plant counts as "in front of" an enemy until it is this far behind the enemy's position. */
const BEHIND_TOLERANCE = 0.3;
/** Pause between arriving at a plant and the first bite (settling into the stance). */
const FIRST_BITE_DELAY = 0.2;
/** Plants that don't shoot still notice an enemy closing in: within this far ahead of them (world X). */
const NOTICE_RANGE = 4.2;
/** A burst plant also goes off for an enemy right beside it in a neighbouring row: within this of its centre (world X). */
const BESIDE = 1;

const _muzzle = new Vector3();
const _dir = new Vector3();
const _aim = new Vector3();
const _at = new Vector3();
const _incoming = new Vector3(1, 0, 0);
const _outgoing = new Vector3(-1, 0, 0);

/**
 * Runs the fighting, lane by lane:
 * - plants spot enemies ahead of them in their own lane, focus on them, and
 *   fire on a fixed cadence (wind-up, then the seed leaves the nozzle);
 * - enemies walking into a plant stop, square up and bite on their own
 *   cadence; damage lands exactly when the jaws close, and only if that same
 *   plant is still standing there; when it falls they walk on;
 * - seeds that sweep through an enemy in their lane deal their damage once.
 *
 * All timers carry their overshoot from frame to frame, so the cadence is the
 * same at 20 fps and 144 fps. Health is never shown: plants and enemies show
 * damage through their own animation and deterioration.
 */
export class CombatSystem implements System {
  private readonly o: CombatSystemOptions;
  private readonly shooters = new Map<number, ShooterState>();
  private readonly biters = new Map<number, BiterState>();
  private readonly bursters = new Map<number, BursterState>();
  private readonly devourers = new Map<number, DevourerState>();
  private readonly shields = new Map<number, ShieldState>();
  /** Running totals, for tests and diagnostics. */
  readonly stats = {
    shots: 0,
    bites: 0,
    hits: 0,
    plantsLost: 0,
    enemiesDefeated: 0,
    reflected: 0,
    bursts: 0,
    burstHits: 0,
    slowed: 0,
    swallowed: 0,
    shelters: 0,
    pushed: 0,
    blocked: 0,
    vaults: 0,
  };

  constructor(options: CombatSystemOptions) {
    this.o = options;
    options.events.on("plant:died", () => {
      this.stats.plantsLost++;
      options.audio?.play("plantDeath");
    });
    options.events.on("enemy:died", () => {
      this.stats.enemiesDefeated++;
    });
  }

  /**
   * The hit test the projectile system calls for every step of every seed:
   * the first active enemy in the seed's lane whose body overlaps the swept
   * segment takes the hit.
   */
  readonly resolveHit = (projectile: Projectile, fromX: number, toX: number): boolean => {
    if (projectile.boomerang) {
      this.pierce(projectile, projectile.boomerang.hit, Math.min(fromX, toX), Math.max(fromX, toX), toX < fromX);
      return false;
    }
    let best: ActiveEnemy | null = null;
    let bestFront = Infinity;
    for (const enemy of this.o.enemies.enemies) {
      if (enemy.row !== projectile.row || !this.o.enemies.canBeHit(enemy)) continue;
      const body = enemy.species.combat.body;
      const front = enemy.x - body.front;
      const back = enemy.x + body.back;
      if (back < fromX || front > toX) continue;
      if (front < bestFront) {
        bestFront = front;
        best = enemy;
      }
    }
    if (!best) return false;
    const result = this.o.enemies.damage(best.id, projectile.damage);
    if (result.taken <= 0) return false;
    this.stats.hits++;
    // Impact on the body's front surface (or where the seed is, if it started inside).
    const x = Math.max(fromX, Math.min(toX, bestFront));
    _at.set(x, projectile.position.y, projectile.position.z);
    const floor = this.o.groundHeight(x) + 0.02;
    if (projectile.kind === "dew") {
      this.o.effects?.splat(_at, _incoming, floor);
    } else {
      this.o.effects?.impact(_at, _incoming, floor);
      this.o.audio?.play("impact", { pan: x / 12, volume: result.killed ? 1.2 : 1 });
    }
    if (projectile.slow && !result.killed && this.o.enemies.applySlow(best.id, projectile.slow)) this.stats.slowed++;
    this.o.events.emit("projectile:hit", { enemyId: best.id, row: best.row, x, kind: projectile.kind, killed: result.killed });
    return true;
  };

  /** A boomerang shot cuts through every enemy along its segment that it hasn't hit on this leg. */
  private pierce(projectile: Projectile, already: Set<number>, lo: number, hi: number, returning: boolean): void {
    for (const enemy of [...this.o.enemies.enemies]) {
      if (enemy.row !== projectile.row || already.has(enemy.id) || !this.o.enemies.canBeHit(enemy)) continue;
      const body = enemy.species.combat.body;
      if (enemy.x + body.back < lo || enemy.x - body.front > hi) continue;
      already.add(enemy.id);
      const result = this.o.enemies.damage(enemy.id, projectile.damage);
      if (result.taken <= 0) continue;
      this.stats.hits++;
      const x = Math.max(lo, Math.min(hi, returning ? enemy.x + body.back * 0.5 : enemy.x - body.front));
      _at.set(x, projectile.position.y, projectile.position.z);
      this.o.effects?.impact(_at, returning ? _outgoing : _incoming, this.o.groundHeight(x) + 0.02);
      this.o.events.emit("projectile:hit", { enemyId: enemy.id, row: enemy.row, x, kind: projectile.kind, killed: result.killed });
    }
  }

  /** A boomerang shot made it home: its plant catches it, if it's still there. */
  readonly shotReturned = (projectile: Projectile): void => {
    const plant = this.o.plants.byId(projectile.sourceId);
    const caught = !!plant && !plant.health.dead && !plant.model.dying;
    if (caught) plant.model.catchShot();
    this.o.events.emit("projectile:returned", { plantId: projectile.sourceId, row: projectile.row, x: projectile.position.x, kind: projectile.kind, caught });
  };

  update(dt: number): void {
    this.updateEnemies(dt);
    this.updatePlants(dt);
    this.forgetGone();
  }

  /** The plant an enemy is walking into or standing at: the nearest one ahead of it in its lane. */
  private plantAhead(enemy: ActiveEnemy): PlacedPlant | null {
    let best: PlacedPlant | null = null;
    for (const plant of this.o.plants.plants) {
      if (plant.tile.row !== enemy.row || plant.health.dead) continue;
      const px = plant.tile.center.x;
      if (px > enemy.x + BEHIND_TOLERANCE) continue;
      if (!best || px > best.tile.center.x) best = plant;
    }
    return best;
  }

  private updateEnemies(dt: number): void {
    for (const enemy of this.o.enemies.enemies) {
      let state = this.biters.get(enemy.id);
      if (!state) {
        state = { cooldown: 0, blockedBy: null, pendingBite: null };
        this.biters.set(enemy.id, state);
      }
      // Leaping, shoved, dazed or seized by a plant: no eating (the enemy system moves it).
      if (this.o.enemies.isBusy(enemy)) {
        if (!enemy.held) enemy.stopX = null;
        enemy.eating = false;
        enemy.model.setEating(false);
        state.blockedBy = null;
        state.pendingBite = null;
        state.cooldown = Math.max(state.cooldown, FIRST_BITE_DELAY);
        continue;
      }
      const canFight = this.o.enemies.isActive(enemy) && enemy.model.phase === "walking";
      const plant = canFight ? this.plantAhead(enemy) : null;
      // It stands its bite's reach in front of the plant's front.
      const reach = plant ? plant.species.combat.front + enemy.species.combat.reach : 0;
      if (plant) {
        const spot = plant.tile.center.x + reach;
        // Clamp movement at the eating spot; a plant planted right under an enemy is eaten where it stands.
        enemy.stopX = Math.min(enemy.x, spot);
      } else {
        enemy.stopX = null;
      }
      const contact = !!plant && enemy.x <= plant.tile.center.x + reach + CONTACT_SLOP;
      // A leaper jumps the first plant in its way instead of eating it (once).
      if (contact && enemy.species.vault && !enemy.vaulted && this.leapOver(enemy, plant)) {
        state.blockedBy = null;
        state.pendingBite = null;
        continue;
      }
      if (contact) {
        if (state.blockedBy !== plant.id) {
          state.blockedBy = plant.id;
          state.cooldown = Math.max(state.cooldown, FIRST_BITE_DELAY);
        }
      } else {
        state.blockedBy = null;
      }
      enemy.eating = contact;
      enemy.model.setEating(contact);

      // Cooldowns only build up while there is something to bite (not mid-tantrum).
      const tantrum = enemy.model.throwingTantrum;
      state.cooldown = contact && !tantrum ? state.cooldown - dt : Math.max(0, state.cooldown - dt);
      if (!contact || tantrum) state.pendingBite = null;

      // A bite in progress lands when the jaws close, and only on the plant it started on.
      if (state.pendingBite) {
        state.pendingBite.timer -= dt;
        if (state.pendingBite.timer <= 0) {
          const target = this.o.plants.byId(state.pendingBite.plantId);
          state.pendingBite = null;
          if (target && !target.health.dead && state.blockedBy === target.id && this.o.enemies.isActive(enemy)) {
            this.bitePlant(enemy, target);
          }
        }
      }

      if (contact && !tantrum && !state.pendingBite && state.cooldown <= 0) {
        const impact = enemy.model.bite();
        // If the bite was due earlier in this frame, that time has already passed.
        state.pendingBite = { timer: impact + state.cooldown, plantId: plant.id };
        // Rage bites sooner; sticky goo slows the jaws down.
        state.cooldown += enemy.species.combat.bite.interval * this.o.enemies.biteScale(enemy);
      }
    }
  }

  /** Where a leaper lands past `plant`, and the jump itself. */
  private leapOver(enemy: ActiveEnemy, plant: PlacedPlant): boolean {
    const vault = enemy.species.vault!;
    const px = plant.tile.center.x;
    const tile = this.o.tileSize ?? 2;
    // Another plant right behind: land on the tile border between the two.
    const behind = this.o.plants.plants.some(
      (p) => p.tile.row === plant.tile.row && !p.health.dead && p.id !== plant.id && p.tile.center.x < px - 0.1 && p.tile.center.x > px - tile * 1.5,
    );
    const toX = px - (behind ? tile * 0.5 : vault.clearance);
    const scale = plant.species.fieldScale ?? 1;
    let height = 1.2;
    for (const box of plant.species.hitVolumes) height = Math.max(height, box.max.y * scale);
    if (!this.o.enemies.vault(enemy.id, toX, Math.min(2.6, height), plant.species.id)) return false;
    this.stats.vaults++;
    return true;
  }

  private bitePlant(enemy: ActiveEnemy, plant: PlacedPlant): void {
    // A shield up: the bite bounces off harmlessly.
    const shield = this.shields.get(plant.id);
    if (plant.species.combat.shield && shield && shield.shield > 0) {
      plant.model.shieldHit();
      this.stats.blocked++;
      enemy.model.setEating(true);
      const c = plant.tile.center;
      this.o.events.emit("plant:blocked", { plantId: plant.id, enemyId: enemy.id, speciesId: plant.species.id, row: plant.tile.row, x: c.x });
      return;
    }
    // A lit burst plant is past caring: the bite lands but it is about to go off.
    const taken = plant.model.igniting ? 0 : this.o.plants.damage(plant.id, enemy.species.combat.bite.damage);
    if (plant.model.igniting) {
      enemy.model.setEating(true);
      return;
    }
    if (taken <= 0) return;
    this.stats.bites++;
    const c = plant.tile.center;
    // Bits fly from where the jaws closed (the plant's front), and leaves shake loose at its base.
    if (plant.model.getMuzzle(_muzzle, _dir)) {
      this.o.effects?.impact(_muzzle, _outgoing, c.y + 0.02);
    }
    _at.set(c.x, c.y + 0.35, c.z);
    this.o.effects?.leafHurt(_at, c.y + 0.02, 1 - plant.health.fraction);
    this.o.audio?.play("bite", { pan: c.x / 12 });
    this.o.events.emit("enemy:bite", { id: enemy.id, row: enemy.row, plantId: plant.id });
    if (plant.health.dead) {
      _at.set(c.x, c.y + 0.3, c.z);
      this.o.effects?.plantDeath(_at, c.y + 0.02);
    }
    const reflect = plant.species.combat.reflect;
    if (reflect && reflect > 0) this.prick(enemy, plant, reflect);
    if (plant.species.combat.shield && !plant.health.dead) this.shelter(plant);
  }

  /** A shy plant that was just bitten folds up behind its shield and shoves the zombies around it back. */
  private shelter(plant: PlacedPlant): void {
    const stats = plant.species.combat.shield!;
    let state = this.shields.get(plant.id);
    if (!state) {
      state = { shield: 0, recharge: 0 };
      this.shields.set(plant.id, state);
    }
    if (state.recharge > 0 || !plant.model.ready) return;
    state.shield = stats.duration;
    state.recharge = stats.recharge;
    plant.model.shelter(stats.duration, Math.max(0, stats.recharge - stats.duration));
    this.stats.shelters++;
    const c = plant.tile.center;
    let pushed = 0;
    for (const enemy of [...this.o.enemies.enemies]) {
      if (!this.o.enemies.isActive(enemy) || Math.abs(enemy.row - plant.tile.row) > stats.rows) continue;
      const body = enemy.species.combat.body;
      if (enemy.x - body.front > c.x + stats.reach || enemy.x + body.back < c.x - BESIDE) continue;
      if (this.o.enemies.knockback(enemy.id, stats.push, stats.stun)) {
        pushed++;
        const bite = this.biters.get(enemy.id);
        if (bite) {
          bite.pendingBite = null;
          bite.blockedBy = null;
        }
      }
    }
    this.stats.pushed += pushed;
    _at.set(c.x, c.y + 0.5, c.z);
    this.o.shockwaves?.wave(_at, c.y + 0.02, stats.reach + 0.6);
    this.o.events.emit("plant:sheltered", { plantId: plant.id, speciesId: plant.species.id, row: plant.tile.row, x: c.x, pushed, shield: stats.duration });
  }

  /** Thorns: the biter gets a mouthful of spines. */
  private prick(enemy: ActiveEnemy, plant: PlacedPlant, amount: number): void {
    plant.model.prick();
    const result = this.o.enemies.damage(enemy.id, amount);
    if (result.taken <= 0) return;
    this.stats.reflected += result.taken;
    const c = plant.tile.center;
    if (!plant.model.getMuzzle(_muzzle, _dir)) _muzzle.set(c.x + 0.8, c.y + 0.8, c.z);
    this.o.effects?.thorns(_muzzle, c.y + 0.02);
    this.o.events.emit("plant:reflected", {
      plantId: plant.id,
      enemyId: enemy.id,
      speciesId: plant.species.id,
      enemySpeciesId: enemy.species.id,
      row: enemy.row,
      x: _muzzle.x,
      amount: result.taken,
    });
  }

  /** The nearest enemy a plant can shoot at: same lane, ahead of it, in range and targetable. */
  private targetFor(plant: PlacedPlant): ActiveEnemy | null {
    const px = plant.tile.center.x;
    const range = plant.species.combat.attack?.boomerang?.range ?? Infinity;
    let best: ActiveEnemy | null = null;
    for (const enemy of this.o.enemies.enemies) {
      if (enemy.row !== plant.tile.row || !this.o.enemies.canBeHit(enemy)) continue;
      if (enemy.x + enemy.species.combat.body.back < px || enemy.x > this.o.rangeMaxX) continue;
      if (enemy.x - enemy.species.combat.body.front > px + range) continue;
      if (!best || enemy.x < best.x) best = enemy;
    }
    return best;
  }

  /** A plant without an attack keeps an eye on the nearest enemy coming at it down its lane. */
  private watch(plant: PlacedPlant): void {
    if (plant.health.dead) return;
    if (!plant.model.ready) {
      plant.model.setAlert(null);
      return;
    }
    const px = plant.tile.center.x;
    let nearest: ActiveEnemy | null = null;
    for (const enemy of this.o.enemies.enemies) {
      if (enemy.row !== plant.tile.row || !this.o.enemies.isActive(enemy)) continue;
      const ahead = enemy.x - px;
      if (ahead < -BEHIND_TOLERANCE || ahead > NOTICE_RANGE) continue;
      if (!nearest || enemy.x < nearest.x) nearest = enemy;
    }
    if (nearest) {
      const height = nearest.species.combat.body.height * 0.7;
      plant.model.setAlert(_aim.set(nearest.x, nearest.model.root.position.y + height, nearest.z));
    } else {
      plant.model.setAlert(null);
    }
  }

  /** Forgets every fight in progress (a fresh field) and zeroes the running totals. */
  reset(): void {
    this.shooters.clear();
    this.biters.clear();
    this.bursters.clear();
    this.devourers.clear();
    this.shields.clear();
    for (const key of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[key] = 0;
  }

  /** Whether an enemy is close enough to set a burst plant off: ahead in its row, or right beside it. */
  private triggers(plant: PlacedPlant, enemy: ActiveEnemy, trigger: number): boolean {
    if (!this.o.enemies.isActive(enemy) || !enemy.model.targetable) return false;
    const px = plant.tile.center.x;
    const body = enemy.species.combat.body;
    const dr = Math.abs(enemy.row - plant.tile.row);
    if (dr === 0) return enemy.x - body.front <= px + trigger && enemy.x + body.back >= px - BESIDE;
    return dr === 1 && Math.abs(enemy.x - px) <= BESIDE;
  }

  /** Single-use burst plants: watch for zombies, light the fuse, then go off. */
  private updateBurster(plant: PlacedPlant, burst: NonNullable<PlacedPlant["species"]["combat"]["burst"]>, dt: number): void {
    let state = this.bursters.get(plant.id);
    if (!state) {
      state = { fuse: null };
      this.bursters.set(plant.id, state);
    }
    if (plant.model.spent) return;
    if (state.fuse === null) {
      if (plant.health.dead || !plant.model.ready) {
        this.watch(plant);
        return;
      }
      let near: ActiveEnemy | null = null;
      for (const enemy of this.o.enemies.enemies) {
        if (this.triggers(plant, enemy, burst.trigger)) {
          near = enemy;
          break;
        }
      }
      if (!near) {
        this.watch(plant);
        return;
      }
      plant.model.setAlert(_aim.set(near.x, near.model.root.position.y + near.species.combat.body.height * 0.6, near.z));
      state.fuse = plant.model.ignite() || burst.fuse;
      const c = plant.tile.center;
      this.o.events.emit("plant:ignited", { plantId: plant.id, speciesId: plant.species.id, row: plant.tile.row, x: c.x, fuse: state.fuse });
      return;
    }
    state.fuse -= dt;
    if (state.fuse <= 0) this.detonate(plant, burst);
  }

  /** The burst: every enemy in the tiles around the plant takes the damage at once. */
  private detonate(plant: PlacedPlant, burst: NonNullable<PlacedPlant["species"]["combat"]["burst"]>): void {
    const c = plant.tile.center;
    const tile = this.o.tileSize ?? 2;
    const halfWidth = (burst.radius + 0.5) * tile;
    plant.model.detonate();
    if (!plant.model.getBurstOrigin(_at)) _at.set(c.x, c.y + 0.7, c.z);
    let hits = 0;
    let defeated = 0;
    for (const enemy of [...this.o.enemies.enemies]) {
      if (!this.o.enemies.isActive(enemy) || Math.abs(enemy.row - plant.tile.row) > burst.radius) continue;
      const body = enemy.species.combat.body;
      if (enemy.x + body.back < c.x - halfWidth || enemy.x - body.front > c.x + halfWidth) continue;
      const result = this.o.enemies.damage(enemy.id, burst.damage);
      if (result.taken <= 0) continue;
      hits++;
      if (result.killed) defeated++;
    }
    this.o.plants.spend(plant.id);
    this.stats.bursts++;
    this.stats.burstHits += hits;
    this.o.burstEffects?.burst(_at, c.y + 0.02, halfWidth);
    this.o.events.emit("plant:burst", { plantId: plant.id, speciesId: plant.species.id, row: plant.tile.row, col: plant.tile.col, x: c.x, hits, defeated });
  }

  private updatePlants(dt: number): void {
    for (const plant of this.o.plants.plants) {
      const combat = plant.species.combat;
      if (combat.burst) {
        this.updateBurster(plant, combat.burst, dt);
        continue;
      }
      if (combat.devour) {
        this.updateDevourer(plant, combat.devour, dt);
        continue;
      }
      if (combat.shield) {
        const shield = this.shields.get(plant.id);
        if (shield) {
          shield.shield = Math.max(0, shield.shield - dt);
          shield.recharge = Math.max(0, shield.recharge - dt);
        }
      }
      const attack = combat.attack;
      if (!attack) {
        this.watch(plant);
        continue;
      }
      let state = this.shooters.get(plant.id);
      if (!state) {
        state = { cooldown: 0, pendingShot: null };
        this.shooters.set(plant.id, state);
      }
      if (plant.health.dead) {
        state.pendingShot = null;
        continue;
      }
      // A plant still sprouting can't fight yet.
      const target = plant.model.ready ? this.targetFor(plant) : null;
      if (target) {
        const height = target.species.combat.body.height * 0.55;
        plant.model.setAlert(_aim.set(target.x, target.model.root.position.y + height, target.z));
      } else {
        plant.model.setAlert(null);
      }

      // The cadence only runs while there is a target; idle plants are ready at once.
      state.cooldown = target ? state.cooldown - dt : Math.max(0, state.cooldown - dt);

      if (state.pendingShot !== null) {
        state.pendingShot -= dt;
        if (state.pendingShot <= 0) {
          const overshoot = -state.pendingShot;
          state.pendingShot = null;
          this.fire(plant, attack, overshoot);
        }
      }

      if (target && state.pendingShot === null && state.cooldown <= 0) {
        const windup = plant.model.attack();
        // Carry any overshoot so the cadence holds at any frame rate.
        state.pendingShot = windup + state.cooldown;
        state.cooldown += attack.interval;
        if (state.pendingShot <= 0) {
          const overshoot = -state.pendingShot;
          state.pendingShot = null;
          this.fire(plant, attack, overshoot);
        }
      }
    }
  }

  /** A devouring plant: wait for a small zombie to come close, swallow it, digest it (defenceless), burp, repeat. */
  private updateDevourer(plant: PlacedPlant, devour: NonNullable<PlacedPlant["species"]["combat"]["devour"]>, dt: number): void {
    let state = this.devourers.get(plant.id);
    if (!state) {
      state = { phase: "ready", timer: 0, prey: null, meal: null };
      this.devourers.set(plant.id, state);
    }
    const c = plant.tile.center;
    if (plant.health.dead || plant.model.dying) {
      if (state.prey !== null) this.o.enemies.hold(state.prey, false);
      state.prey = null;
      return;
    }
    switch (state.phase) {
      case "ready": {
        const prey = plant.model.ready ? this.preyFor(plant, devour.range) : null;
        if (!prey) {
          this.watch(plant);
          return;
        }
        if (!this.o.enemies.hold(prey.id)) return;
        _aim.set(prey.x, prey.model.root.position.y + prey.species.combat.body.height * 0.6, prey.z);
        state.phase = "lunge";
        state.prey = prey.id;
        state.timer = Math.max(0.05, plant.model.devour(_aim));
        this.o.events.emit("plant:lunged", { plantId: plant.id, enemyId: prey.id, speciesId: plant.species.id, row: plant.tile.row, x: c.x });
        return;
      }
      case "lunge": {
        state.timer -= dt;
        if (state.timer > 0) return;
        const prey = state.prey !== null ? this.o.enemies.get(state.prey) : null;
        state.prey = null;
        if (!prey || !this.o.enemies.isActive(prey)) {
          // It got away (defeated by something else): nothing to digest.
          state.phase = "burp";
          state.timer = plant.model.burp();
          return;
        }
        if (!plant.model.getMouth(_at)) _at.set(c.x + 0.3, c.y + 1.2, c.z);
        this.o.enemies.swallow(prey.id, _at);
        state.meal = prey.id;
        this.stats.swallowed++;
        this.o.effects?.impact(_at, _outgoing, c.y + 0.02);
        state.phase = "digest";
        state.timer = devour.digest + SWALLOW_PULL;
        plant.model.setDigestion(1);
        this.o.events.emit("plant:devoured", {
          plantId: plant.id,
          enemyId: prey.id,
          speciesId: plant.species.id,
          enemySpeciesId: prey.species.id,
          row: plant.tile.row,
          x: c.x,
          digest: devour.digest,
        });
        return;
      }
      case "digest": {
        state.timer -= dt;
        // The swallowed zombie flies into the mouth, wherever the mouth moves meanwhile.
        if (state.meal !== null) {
          const gulp = this.o.enemies.get(state.meal)?.gulp;
          if (gulp && plant.model.getMouth(_at)) gulp.to.copy(_at);
          else if (!gulp) state.meal = null;
        }
        plant.model.setAlert(null);
        plant.model.setDigestion(Math.min(1, Math.max(0, state.timer / devour.digest)));
        if (state.timer > 0) return;
        state.phase = "burp";
        state.timer = plant.model.burp();
        this.o.events.emit("plant:burped", { plantId: plant.id, speciesId: plant.species.id, row: plant.tile.row, x: c.x });
        return;
      }
      case "burp": {
        state.timer -= dt;
        if (state.timer <= 0) state.phase = "ready";
        return;
      }
    }
  }

  /** The nearest small zombie close enough to swallow: in the plant's row, in reach, on its feet and not mid-leap. */
  private preyFor(plant: PlacedPlant, range: number): ActiveEnemy | null {
    const px = plant.tile.center.x;
    let best: ActiveEnemy | null = null;
    for (const enemy of this.o.enemies.enemies) {
      if (enemy.row !== plant.tile.row || !enemy.species.swallowable || !this.o.enemies.canBeHit(enemy)) continue;
      if (enemy.leap || enemy.model.phase !== "walking") continue;
      const body = enemy.species.combat.body;
      if (enemy.x - body.front > px + range || enemy.x + body.back < px - BEHIND_TOLERANCE) continue;
      if (!best || enemy.x < best.x) best = enemy;
    }
    return best;
  }

  /** Is this devouring plant busy digesting (and so defenceless)? For tests and the bots. */
  digesting(plantId: number): boolean {
    const state = this.devourers.get(plantId);
    return !!state && state.phase !== "ready";
  }

  /** Can this shy plant fold up again right now? For tests and the bots. */
  shieldReady(plantId: number): boolean {
    return (this.shields.get(plantId)?.recharge ?? 0) <= 0;
  }

  private fire(plant: PlacedPlant, attack: NonNullable<PlacedPlant["species"]["combat"]["attack"]>, overshoot: number): void {
    const c = plant.tile.center;
    if (!plant.model.getMuzzle(_muzzle, _dir)) _muzzle.set(c.x + 1, c.y + 1.2, c.z);
    const kind = attack.projectile ?? "seed";
    this.o.projectiles.spawn({
      row: plant.tile.row,
      laneZ: this.o.laneZ(plant.tile.row),
      sourceId: plant.id,
      position: _muzzle,
      originX: c.x,
      speed: attack.projectileSpeed,
      damage: attack.damage,
      advance: overshoot,
      kind,
      slow: attack.slow ?? null,
      boomerang: attack.boomerang ?? null,
    });
    this.stats.shots++;
    if (kind === "dew") {
      this.o.effects?.dewMuzzle(_muzzle, _dir);
    } else if (kind === "samara") {
      this.o.effects?.trail(_muzzle, "samara");
      this.o.effects?.trail(_muzzle, "samara");
    } else {
      this.o.effects?.muzzle(_muzzle, _dir);
      this.o.audio?.play("shoot", { pan: c.x / 12, volume: 0.85 });
    }
    this.o.events.emit("plant:attack", { plantId: plant.id, row: plant.tile.row, speciesId: plant.species.id, kind, x: c.x });
  }

  private forgetGone(): void {
    if (this.shooters.size > this.o.plants.plants.length) {
      const ids = new Set(this.o.plants.plants.map((p) => p.id));
      for (const id of this.shooters.keys()) if (!ids.has(id)) this.shooters.delete(id);
    }
    if (this.bursters.size + this.devourers.size + this.shields.size > this.o.plants.plants.length) {
      const ids = new Set(this.o.plants.plants.map((p) => p.id));
      for (const map of [this.bursters, this.devourers, this.shields]) for (const id of map.keys()) if (!ids.has(id)) map.delete(id);
    }
    if (this.biters.size > this.o.enemies.enemies.length) {
      const ids = new Set(this.o.enemies.enemies.map((e) => e.id));
      for (const id of this.biters.keys()) if (!ids.has(id)) this.biters.delete(id);
    }
  }
}
