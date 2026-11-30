/** Anything that needs a per-frame tick. Register it with `Game.addSystem`. */
export interface System {
  /**
   * @param dt Seconds since the previous frame, clamped to avoid big jumps.
   * @param elapsed Seconds since the game started.
   */
  update(dt: number, elapsed: number): void;
  dispose?(): void;
}
