/** Easing curves for short, snappy cartoon animations. All map 0..1 → ~0..1. */

export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Progress of `t` through the window [start, start + length], clamped to 0..1. */
export const window01 = (t: number, start: number, length: number): number => clamp01((t - start) / length);

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

export const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2;

/** Overshoots a little, then settles: the classic "pop". */
export function easeOutBack(t: number, overshoot = 1.70158): number {
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + overshoot * Math.pow(t - 1, 2);
}

/** Springy settle with a couple of decaying wobbles. */
export function easeOutElastic(t: number, bounciness = 1): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) * bounciness + 1;
}

/**
 * A critically-damped-ish spring for squash & stretch and wobbles. Kick it
 * with `impulse`, read `value` each frame.
 */
export class Spring {
  value = 0;
  velocity = 0;
  stiffness: number;
  damping: number;

  constructor(stiffness = 180, damping = 12) {
    this.stiffness = stiffness;
    this.damping = damping;
  }

  impulse(v: number): void {
    this.velocity += v;
  }

  update(dt: number, target = 0): number {
    // Semi-implicit Euler in small steps keeps it stable at low frame rates.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const force = (target - this.value) * this.stiffness - this.velocity * this.damping;
      this.velocity += force * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }

  get resting(): boolean {
    return Math.abs(this.value) < 1e-3 && Math.abs(this.velocity) < 1e-3;
  }
}
