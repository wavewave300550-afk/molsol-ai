import type { Box3, Group, Vector3 } from "three";

/** Moods drive eyes and posture. Species decide what each looks like. */
export type PlantMood = "idle" | "happy" | "focused" | "surprised" | "hurt";

/**
 * A live, animated plant. Models are built facing +X (the enemy side) with
 * their base at the origin; the plant system positions and rotates `root`.
 * Models are plain three.js (no DOM), so they can be unit tested in Node.
 */
export interface PlantModel {
  readonly root: Group;
  /** Advance animation. `elapsed` is game time in seconds. */
  update(dt: number, elapsed: number): void;
  /** Play the "just planted" sequence from an empty tile. */
  playPlanting(): void;
  /** React to being tapped. */
  poke(): void;
  setMood(mood: PlantMood, seconds?: number): void;
  /** Point the eyes at a direction in the model's own space. */
  lookAt(direction: Vector3): void;
  /** Jump to a finished, resting pose (portraits, tests). */
  settle(): void;
  /** 0 disables idle motion (reduced-motion preference), 1 is full. */
  motion: number;
  /** True while a big motion plays (growth, a poke wobble), so shadows should refresh every frame. */
  readonly isAnimating: boolean;
  /**
   * Where projectiles leave the plant: world position and direction.
   * Returns false if the plant has no muzzle.
   */
  getMuzzle(position: Vector3, direction: Vector3): boolean;

  // --- Combat -------------------------------------------------------------------
  /** Fully grown and able to fight (not still sprouting, not defeated). */
  readonly ready: boolean;
  /** An enemy is in range (world position) or the lane is clear (null): focus or relax. */
  setAlert(target: Vector3 | null): void;
  /** Starts the firing animation. Returns seconds until the projectile should leave. */
  attack(): number;
  /** Flinch from being bitten or hit. */
  hurt(): void;
  /** Current health (1 full, 0 none); drives progressive wilting. Never shown as a number. */
  setHealth(fraction: number): void;
  /** Plays the defeat animation; `finished` turns true when it is over. */
  die(): void;
  readonly dying: boolean;
  readonly finished: boolean;
  dispose(): void;
}

/** Combat numbers for a species. Health and damage are internal: never displayed. */
export interface PlantCombatStats {
  readonly maxHealth: number;
  /** Ranged attack down the plant's lane (omit for plants that don't shoot). */
  readonly attack?: {
    readonly damage: number;
    /** Seconds between shots. */
    readonly interval: number;
    /** World units per second. */
    readonly projectileSpeed: number;
  };
}

export type { PortraitFraming } from "../render/portrait.ts";
import type { PortraitFraming } from "../render/portrait.ts";

/** Static description of a plant species: name, card art, how to build it. */
export interface PlantSpecies {
  readonly id: string;
  readonly name: string;
  /** One line for the seed card tooltip / screen readers. */
  readonly blurb: string;
  createModel(): PlantModel;
  /** Size multiplier on the lawn (models are authored for close-ups at 1). */
  readonly fieldScale?: number;
  /** Model-space boxes used to pick the plant with a pointer. */
  readonly hitVolumes: readonly Box3[];
  readonly portrait: PortraitFraming;
  readonly combat: PlantCombatStats;
  /** What the seed costs and how long its card takes to regrow after planting. */
  readonly seed: PlantSeedStats;
}

/** Shop numbers for a species' seed card. */
export interface PlantSeedStats {
  /** Bloom Energy spent when the plant is successfully placed. */
  readonly cost: number;
  /** Seconds before the same seed can be planted again. */
  readonly cooldown: number;
}

export type PlantRejection = "occupied" | "not-plantable" | "unknown-species" | "off-grid";
