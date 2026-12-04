import type { Box3, Group, Vector3 } from "three";
import type { PortraitFraming } from "../render/portrait.ts";

/**
 * Where an enemy is in its life on the lawn:
 * rising out of the ground → walking down its lane (stopping to eat plants)
 * → sinking away at the house, or dying in battle → gone.
 */
export type EnemyPhase = "rising" | "walking" | "sinking" | "dying" | "gone";

/**
 * A live, animated enemy. Models are authored facing +Z with their feet at
 * the origin; the enemy system moves and turns `root`.
 * Plain three.js (no DOM), so models can be unit tested in Node.
 */
export interface EnemyModel {
  readonly root: Group;
  readonly phase: EnemyPhase;
  /** How much of its walking speed it is using right now (0 standing, 1 full stride). */
  readonly stride: number;
  /** 0 disables idle flourishes (reduced-motion preference); walking still happens. */
  motion: number;
  /** Climb out of the ground, then start walking. */
  rise(): void;
  /** Leave the lawn by sinking into the ground. */
  sink(): void;
  /**
   * Advance animation. `distance` is how far the enemy has walked in total;
   * the gait is driven by it, so feet stay in step whatever the frame rate.
   */
  update(dt: number, elapsed: number, distance: number): void;
  /** Jump to a resting pose mid-stride (portraits, tests). */
  settle(gaitPhase?: number): void;

  // --- Combat -------------------------------------------------------------------
  /** Whether projectiles can hit it and plants should aim at it right now. */
  readonly targetable: boolean;
  /** Stand and eat (true) or walk on (false). Transitions are blended. */
  setEating(eating: boolean): void;
  /** Starts one bite. Returns seconds until the jaws close (when damage lands). */
  bite(): number;
  /** Flinch from a projectile hit. */
  hit(): void;
  /** Current health (1 full, 0 none); drives progressive deterioration. Never shown as a number. */
  setHealth(fraction: number): void;
  /** Plays the defeat animation; the phase becomes "gone" when it is over. */
  die(): void;
  /** Called once when a defeated enemy hits the ground (dust, a thud). */
  onDefeatLanded: ((at: Vector3) => void) | null;
  dispose(): void;
}

/** Combat numbers for an enemy type. Health and damage are internal: never displayed. */
export interface EnemyCombatStats {
  readonly maxHealth: number;
  readonly bite: {
    readonly damage: number;
    /** Seconds between bites. */
    readonly interval: number;
  };
  /**
   * How far in front of a plant's front (`PlantCombatStats.front`) the enemy
   * stands to eat it: the distance its bite reaches, in world units after
   * `fieldScale`.
   */
  readonly reach: number;
  /** Body extent along the lane from the enemy's position (world units), for projectile hits. */
  readonly body: { readonly front: number; readonly back: number; readonly height: number };
}

/** Static description of an enemy type. */
export interface EnemySpecies {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  /** Walking speed in world units per second (a tile is 2 units). */
  readonly speed: number;
  /** Random ± fraction applied to `speed` per individual, so crowds don't march in lockstep. */
  readonly speedJitter?: number;
  /** Size multiplier on the lawn. */
  readonly fieldScale?: number;
  createModel(): EnemyModel;
  /** Model-space boxes for picking. */
  readonly hitVolumes: readonly Box3[];
  readonly portrait: PortraitFraming;
  readonly combat: EnemyCombatStats;
}
