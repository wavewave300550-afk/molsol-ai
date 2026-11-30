/**
 * Hit points for anything that can be hurt. Kept entirely internal: the game
 * never shows numbers or bars; models read `fraction` to show damage
 * through posture, expression and wear.
 */
export class Health {
  readonly max: number;
  private value: number;

  constructor(max: number) {
    if (!(max > 0)) throw new Error("Health needs a positive maximum");
    this.max = max;
    this.value = max;
  }

  get current(): number {
    return this.value;
  }

  /** 1 at full health, 0 when dead. */
  get fraction(): number {
    return this.value / this.max;
  }

  get dead(): boolean {
    return this.value <= 0;
  }

  /**
   * Applies damage and returns how much was actually taken (0 once dead, so a
   * corpse can never be "killed" twice).
   */
  damage(amount: number): number {
    if (this.dead || !(amount > 0)) return 0;
    const taken = Math.min(this.value, amount);
    this.value -= taken;
    return taken;
  }
}
