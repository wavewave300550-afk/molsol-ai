import type { System } from "./System.ts";

/**
 * A bundle of systems that run on their own clock and can be frozen as one.
 * The battle (plants, enemies, combat, energy, arrivals...) lives in one of
 * these: pausing the game just stops ticking the group, so every timer in
 * it (spawning, production, cooldowns, bites, seeds in flight, animations)
 * stops exactly where it was and carries on from there on resume. Systems
 * outside the group (wind, clouds, the HUD) keep going.
 */
export class SystemGroup implements System {
  private readonly systems: System[] = [];
  /** While true, nothing in the group runs and its clock stands still. */
  paused = false;
  /** Seconds the group has run (pauses excluded). */
  elapsed = 0;

  add<T extends System>(system: T): T {
    this.systems.push(system);
    return system;
  }

  update(dt: number): void {
    if (this.paused) return;
    this.elapsed += dt;
    for (const system of this.systems) system.update(dt, this.elapsed);
  }

  /** Runs the group for `seconds` in fixed steps (tests, simulations, debug fast-forward). */
  advance(seconds: number, step = 1 / 30): void {
    const wasPaused = this.paused;
    this.paused = false;
    for (let t = 0; t < seconds - 1e-9; t += step) this.update(Math.min(step, seconds - t));
    this.paused = wasPaused;
  }

  dispose(): void {
    for (const system of this.systems) system.dispose?.();
    this.systems.length = 0;
  }
}
