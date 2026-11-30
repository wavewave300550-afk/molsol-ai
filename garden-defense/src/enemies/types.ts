import type { Box3, Group } from "three";
import type { PortraitFraming } from "../render/portrait.ts";

/**
 * Where an enemy is in its life on the lawn:
 * rising out of the ground → walking down its lane → sinking away → gone.
 */
export type EnemyPhase = "rising" | "walking" | "sinking" | "gone";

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
  dispose(): void;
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
  /** Model-space boxes for future targeting and picking. */
  readonly hitVolumes: readonly Box3[];
  readonly portrait: PortraitFraming;
}
