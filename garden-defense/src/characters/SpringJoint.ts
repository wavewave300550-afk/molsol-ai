import type { Object3D } from "three";
import { Spring } from "../utils/easing.ts";

/**
 * Secondary motion for a dangling part (a tie, a floppy ear, a cloth flap):
 * two damped springs chase target angles, so the part lags, overshoots and
 * settles instead of moving rigidly with its parent.
 */
export class SpringJoint {
  private readonly x: Spring;
  private readonly z: Spring;
  private readonly target: Object3D;
  private readonly restX: number;
  private readonly restZ: number;

  constructor(target: Object3D, stiffness = 60, damping = 5) {
    this.target = target;
    this.x = new Spring(stiffness, damping);
    this.z = new Spring(stiffness, damping);
    this.restX = target.rotation.x;
    this.restZ = target.rotation.z;
  }

  /** Chase target angles (radians, relative to rest). Frame-rate independent. */
  update(dt: number, targetX: number, targetZ: number): void {
    this.target.rotation.x = this.restX + this.x.update(dt, targetX);
    this.target.rotation.z = this.restZ + this.z.update(dt, targetZ);
  }

  /** Give it a shove (radians per second). */
  kick(x: number, z: number): void {
    this.x.impulse(x);
    this.z.impulse(z);
  }

  reset(): void {
    this.x.value = this.x.velocity = 0;
    this.z.value = this.z.velocity = 0;
    this.target.rotation.x = this.restX;
    this.target.rotation.z = this.restZ;
  }
}
