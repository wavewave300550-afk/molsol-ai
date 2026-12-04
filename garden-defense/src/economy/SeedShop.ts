import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { CellCoord } from "../grid/GridLayout.ts";
import type { PlantRegistry } from "../plants/PlantRegistry.ts";
import type { PlacedPlant, PlantResult } from "../plants/PlantSystem.ts";
import type { PlantRejection } from "../plants/types.ts";
import type { BloomBank } from "./BloomBank.ts";

/** Why a seed card can't be used right now. */
export type SeedRefusal = "energy" | "cooldown";

/** Everything a seed card needs to draw itself. */
export interface SeedStatus {
  readonly speciesId: string;
  readonly cost: number;
  readonly affordable: boolean;
  /** Seconds until the card has regrown (0 when ready). */
  readonly cooldownLeft: number;
  /** Full regrow time for this seed. */
  readonly cooldownTotal: number;
  /** 0 just planted → 1 fully regrown. */
  readonly recharge: number;
  /** Affordable and regrown: it can be picked up. */
  readonly available: boolean;
}

export type PurchaseResult =
  | { ok: true; plant: PlacedPlant; cost: number }
  | { ok: false; reason: SeedRefusal | PlantRejection };

/** What the shop needs from the plant system. */
export interface PlantingService {
  plant(speciesId: string, cell: CellCoord): PlantResult;
}

export interface SeedShopOptions {
  bank: BloomBank;
  plants: PlantingService;
  registry: PlantRegistry;
  events: EventBus<GameEvents>;
}

/**
 * Sells seeds. Buying is all-or-nothing:
 * 1. the card must be regrown and the bank must cover the price;
 * 2. the plant system tries to put the plant in the ground (it refuses taken
 *    or unplantable tiles);
 * 3. only after it is placed is the price taken and the card starts
 *    regrowing.
 * So a refused tile never costs anything, and energy can never go negative.
 */
export class SeedShop implements System {
  private readonly o: SeedShopOptions;
  /** Seconds left on each species' regrow timer. */
  private readonly cooldowns = new Map<string, number>();
  /** Purchases made, for tests and diagnostics. */
  readonly stats = { purchases: 0, refusals: 0 };

  constructor(options: SeedShopOptions) {
    this.o = options;
  }

  status(speciesId: string): SeedStatus {
    const species = this.o.registry.require(speciesId);
    const cost = species.seed.cost;
    const total = species.seed.cooldown;
    const left = this.cooldowns.get(speciesId) ?? 0;
    const affordable = this.o.bank.canAfford(cost);
    return {
      speciesId,
      cost,
      affordable,
      cooldownLeft: left,
      cooldownTotal: total,
      recharge: total > 0 ? 1 - left / total : 1,
      available: affordable && left <= 0,
    };
  }

  /** Why this seed can't be used now, or null if it can. Regrowing is reported before price. */
  check(speciesId: string): SeedRefusal | null {
    const species = this.o.registry.get(speciesId);
    if (!species) return null; // the plant system reports unknown species
    if ((this.cooldowns.get(speciesId) ?? 0) > 0) return "cooldown";
    if (!this.o.bank.canAfford(species.seed.cost)) return "energy";
    return null;
  }

  /** Like `check`, but tells the player (HUD toast, card shake) when the seed is unavailable. */
  request(speciesId: string): boolean {
    const reason = this.check(speciesId);
    if (reason) this.refuse(speciesId, reason);
    return reason === null;
  }

  /** Buys a seed and plants it on `cell`; nothing is charged unless the plant is placed. */
  buy(speciesId: string, cell: CellCoord): PurchaseResult {
    const reason = this.check(speciesId);
    if (reason) {
      this.refuse(speciesId, reason);
      return { ok: false, reason };
    }
    const result = this.o.plants.plant(speciesId, cell);
    if (!result.ok) return result; // the plant system already explained why
    const species = this.o.registry.require(speciesId);
    const cost = species.seed.cost;
    // Affordability was checked above and nothing else spends in between.
    if (!this.o.bank.spend(cost, "purchase")) throw new Error("Seed paid for with energy that vanished");
    if (species.seed.cooldown > 0) this.cooldowns.set(speciesId, species.seed.cooldown);
    this.stats.purchases++;
    this.o.events.emit("seed:purchased", { speciesId, cost, tile: result.plant.tile });
    return { ok: true, plant: result.plant, cost };
  }

  update(dt: number): void {
    for (const [id, left] of this.cooldowns) {
      const next = left - dt;
      if (next > 0) {
        this.cooldowns.set(id, next);
        continue;
      }
      this.cooldowns.delete(id);
      this.o.events.emit("seed:ready", { speciesId: id });
    }
  }

  /** Every card ready again (a fresh level). */
  reset(): void {
    this.cooldowns.clear();
    this.stats.purchases = 0;
    this.stats.refusals = 0;
  }

  private refuse(speciesId: string, reason: SeedRefusal): void {
    this.stats.refusals++;
    const cost = this.o.registry.get(speciesId)?.seed.cost ?? 0;
    this.o.events.emit("seed:refused", { speciesId, reason, cost, balance: this.o.bank.balance });
  }
}
