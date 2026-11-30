/**
 * Frame-rate independent exponential smoothing: moves `current` towards
 * `target`. `rate` is roughly "how many times per second it closes the gap".
 */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}
