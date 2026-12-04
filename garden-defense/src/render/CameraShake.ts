import { type Camera, Vector3 } from "three";
import type { System } from "../core/System.ts";

/**
 * A short, decaying camera shake for big moments (a Burst Balsam going off).
 * It only nudges the camera's position for a few frames and always puts it
 * back; if the camera is re-framed meanwhile (a resize), that new position
 * becomes the resting one. `motion = 0` turns it off (reduced motion).
 */
export class CameraShake implements System {
  /** 0 turns shaking off. */
  motion = 1;
  private readonly camera: Camera;
  private readonly maxOffset: number;
  private trauma = 0;
  private time = 0;
  private applied = false;
  private readonly offset = new Vector3();
  private readonly shaken = new Vector3();

  constructor(camera: Camera, maxOffset = 0.32) {
    this.camera = camera;
    this.maxOffset = maxOffset;
  }

  /** Adds a jolt, 0..1 (bigger jolts add up, to a limit). */
  kick(amount: number): void {
    if (this.motion <= 0) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  get shaking(): boolean {
    return this.trauma > 0;
  }

  update(dt: number): void {
    const position = this.camera.position;
    // Re-framed while shaking: keep the new position as the resting one.
    if (this.applied && !position.equals(this.shaken)) this.applied = false;
    if (this.applied) position.sub(this.offset);
    this.applied = false;
    if (this.trauma <= 0) return;
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const amount = this.trauma * this.trauma * this.maxOffset * this.motion;
    const t = this.time * 31;
    // Layered sines: an irregular jitter without random numbers (stable in tests).
    this.offset.set(
      (Math.sin(t * 1.0) + Math.sin(t * 2.3 + 1.7) * 0.5) * amount,
      (Math.sin(t * 1.3 + 0.6) + Math.sin(t * 2.9 + 2.1) * 0.5) * amount * 0.6,
      (Math.sin(t * 0.9 + 2.4) + Math.sin(t * 2.1 + 0.3) * 0.5) * amount * 0.5,
    );
    position.add(this.offset);
    this.shaken.copy(position);
    this.applied = true;
  }
}
