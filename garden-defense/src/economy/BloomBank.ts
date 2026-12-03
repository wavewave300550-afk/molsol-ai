import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";

/** Why the balance changed. */
export type EnergyReason = "collect" | "purchase" | "refund" | "grant";

/**
 * The player's Bloom Energy. Amounts are whole numbers and the balance can
 * never go negative: `spend` refuses (and changes nothing) when the bank is
 * short. Every change is announced as `energy:changed`, which the counter in
 * the HUD listens to.
 */
export class BloomBank {
  private value: number;
  private readonly events: EventBus<GameEvents> | null;
  /** Totals for tests and diagnostics. */
  readonly stats = { earned: 0, spent: 0 };

  constructor(events: EventBus<GameEvents> | null, starting: number) {
    this.events = events;
    this.value = BloomBank.sanitize(starting);
  }

  get balance(): number {
    return this.value;
  }

  canAfford(cost: number): boolean {
    return BloomBank.sanitize(cost) <= this.value;
  }

  /** Takes `cost` out of the bank. Returns false (and changes nothing) if it can't be paid. */
  spend(cost: number, reason: EnergyReason = "purchase"): boolean {
    const amount = BloomBank.sanitize(cost);
    if (amount > this.value) return false;
    if (amount === 0) return true;
    this.value -= amount;
    this.stats.spent += amount;
    this.events?.emit("energy:changed", { balance: this.value, delta: -amount, reason });
    return true;
  }

  /** Adds energy. Ignores zero, negative and non-numeric amounts. Returns what was added. */
  earn(amount: number, reason: EnergyReason = "collect"): number {
    const value = BloomBank.sanitize(amount);
    if (value === 0) return 0;
    this.value += value;
    this.stats.earned += value;
    this.events?.emit("energy:changed", { balance: this.value, delta: value, reason });
    return value;
  }

  /** Whole, finite, non-negative. */
  private static sanitize(n: number): number {
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
}
