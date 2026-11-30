import type { Box3, Group, Vector3 } from "three";

/** Moods drive eyes and posture. Species decide what each looks like. */
export type PlantMood = "idle" | "happy" | "focused" | "surprised";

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
   * Where future projectiles leave the plant: world position and direction.
   * Returns false if the plant has no muzzle.
   */
  getMuzzle(position: Vector3, direction: Vector3): boolean;
  dispose(): void;
}

export interface PortraitFraming {
  /** Camera position and look-at target in model space. */
  camera: Vector3;
  target: Vector3;
  fov: number;
}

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
}

export type PlantRejection = "occupied" | "not-plantable" | "unknown-species" | "off-grid";
