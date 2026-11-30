import { Group, type Object3D, Vector3 } from "three";
import { Spring } from "../utils/easing.ts";
import type { PlantModel, PlantMood } from "./types.ts";

/** Everything a species needs to pose its rig for one frame. */
export interface PlantFrame {
  dt: number;
  /** Game time plus a per-plant offset, so neighbours never move in lockstep. */
  time: number;
  /** Seconds since planting started (Infinity once fully grown). */
  growTime: number;
  /** Squash & stretch spring (0 at rest, positive = squashed). */
  squash: number;
  /** Side-to-side wobble spring (radians-ish). */
  wobble: number;
  mood: PlantMood;
  /** Idle motion strength (0 for reduced motion). */
  motion: number;
}

/**
 * Shared behaviour for plant characters: the growth timeline, poke reactions,
 * mood timers and the springs that give everything a cartoon bounce.
 * Species subclass it and implement `pose()` to drive their own rig.
 */
export abstract class PlantModelBase implements PlantModel {
  readonly root = new Group();
  motion = 1;
  /** How long the planting sequence lasts, in seconds. */
  protected growDuration = 1.2;
  private growTime = Number.POSITIVE_INFINITY;
  private readonly squash = new Spring(210, 10);
  private readonly wobble = new Spring(70, 5.5);
  private mood: PlantMood = "idle";
  private moodTimer = 0;
  private readonly offset = Math.random() * 100;
  protected muzzleMarker: Object3D | null = null;

  playPlanting(): void {
    this.growTime = 0;
    this.setMood("happy", this.growDuration + 1.6);
  }

  poke(): void {
    this.squash.impulse(5);
    this.wobble.impulse(Math.random() < 0.5 ? -2.4 : 2.4);
    this.setMood("happy", 1.4);
    this.onPoke();
  }

  setMood(mood: PlantMood, seconds = 0): void {
    this.mood = mood;
    this.moodTimer = seconds;
  }

  get isAnimating(): boolean {
    return this.growTime < this.growDuration + 0.4 || !this.squash.resting || !this.wobble.resting;
  }

  settle(): void {
    this.growTime = Number.POSITIVE_INFINITY;
    this.squash.value = this.squash.velocity = 0;
    this.wobble.value = this.wobble.velocity = 0;
    this.pose({ dt: 0, time: 0, growTime: Number.POSITIVE_INFINITY, squash: 0, wobble: 0, mood: this.mood, motion: 0 });
    this.onSettle();
  }

  update(dt: number, elapsed: number): void {
    if (this.growTime !== Number.POSITIVE_INFINITY) {
      this.growTime += dt;
      if (this.growTime > this.growDuration + 2) this.growTime = Number.POSITIVE_INFINITY;
    }
    if (this.moodTimer > 0) {
      this.moodTimer -= dt;
      if (this.moodTimer <= 0) this.mood = "idle";
    }
    this.pose({
      dt,
      time: elapsed + this.offset,
      growTime: this.growTime,
      squash: this.squash.update(dt),
      wobble: this.wobble.update(dt),
      mood: this.mood,
      motion: this.motion,
    });
  }

  getMuzzle(position: Vector3, direction: Vector3): boolean {
    if (!this.muzzleMarker) return false;
    this.root.updateMatrixWorld(true);
    this.muzzleMarker.getWorldPosition(position);
    direction.set(1, 0, 0).transformDirection(this.muzzleMarker.matrixWorld);
    return true;
  }

  abstract lookAt(direction: Vector3): void;
  abstract dispose(): void;
  /** Drive the rig for one frame. */
  protected abstract pose(frame: PlantFrame): void;
  protected onPoke(): void {}
  protected onSettle(): void {}
}
