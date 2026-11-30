import type { System } from "../core/System.ts";
import { windUniforms } from "../render/wind.ts";
import { damp } from "../utils/math.ts";

/** Drives the GPU sway of every wind-enabled material (foliage, grass, flowers). */
export class Wind implements System {
  /** Set false for reduced motion: the garden eases to a standstill. */
  enabled = true;
  private time = 0;

  update(dt: number): void {
    this.time += dt;
    windUniforms.uWindTime.value = this.time;
    windUniforms.uWindStrength.value = damp(windUniforms.uWindStrength.value, this.enabled ? 1 : 0, 3, dt);
  }
}
