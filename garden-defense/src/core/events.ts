import type { CellCoord } from "../grid/GridLayout.ts";
import type { TileRecord } from "../grid/GridModel.ts";
import type { EnergyReason } from "../economy/BloomBank.ts";
import type { SeedRefusal } from "../economy/SeedShop.ts";
import type { PlantRejection } from "../plants/types.ts";

/**
 * Every event the game can emit. Add new entries here as systems arrive
 * (e.g. "enemy:spawned", "wave:started").
 */
export interface GameEvents {
  /** The tile under the pointer changed. `null` when the pointer leaves the field. */
  "tile:hover": { cell: CellCoord | null; tile: TileRecord | null };
  /** A tile was chosen by click, tap or keyboard. `null` clears the selection. */
  "tile:select": { cell: CellCoord | null; tile: TileRecord | null; source: "pointer" | "keyboard" };
  /** A seed card was picked up (ready to plant) or put down (`null`). */
  "seed:armed": { speciesId: string | null };
  /** A plant was put in the ground. */
  "plant:placed": { tile: TileRecord; speciesId: string };
  /** Planting was refused, e.g. because the tile is taken. */
  "plant:rejected": { tile: TileRecord | null; speciesId: string; reason: PlantRejection };
  /** The player tapped a planted plant. */
  "plant:poked": { tile: TileRecord; speciesId: string };
  /** An enemy climbed out of the ground at the right edge of its lane. */
  "enemy:spawned": { id: number; speciesId: string; row: number };
  /** An enemy walked all the way to the house end of its lane. */
  "enemy:reachedHouse": { id: number; speciesId: string; row: number };
  /** An enemy left the scene (after reaching the house, being defeated, or cleared). */
  "enemy:removed": { id: number; speciesId: string; row: number };
  /** A plant released a shot. */
  "plant:attack": { plantId: number; row: number; speciesId: string };
  /** A plant took damage (amount only; never shown on screen). */
  "plant:damaged": { tile: TileRecord; speciesId: string; amount: number };
  /** A plant was defeated (its death animation is starting). */
  "plant:died": { tile: TileRecord; speciesId: string };
  /** An enemy's jaws closed on a plant. */
  "enemy:bite": { id: number; row: number; plantId: number };
  /** A projectile struck an enemy. */
  "projectile:hit": { enemyId: number; row: number; x: number };
  /** An enemy took damage (amount only; never shown on screen). */
  "enemy:damaged": { id: number; row: number; amount: number };
  /** An enemy was defeated (its death animation is starting). */
  "enemy:died": { id: number; speciesId: string; row: number };
  /** The Bloom Energy balance changed (never negative). */
  "energy:changed": { balance: number; delta: number; reason: EnergyReason };
  /** A Bloom bud appeared over the lawn (world position of where it will hover). */
  "bloom:spawned": { id: number; x: number; z: number };
  /** The player grabbed a Bloom bud; it is flying to the energy counter. */
  "bloom:collected": { id: number; value: number };
  /** A collected bud reached the counter and its energy was added. */
  "bloom:banked": { id: number; value: number };
  /** A Bloom bud nobody collected faded away. */
  "bloom:expired": { id: number };
  /** A seed was paid for: the plant is in the ground and the card starts regrowing. */
  "seed:purchased": { speciesId: string; cost: number; tile: TileRecord };
  /** A seed card could not be used (not enough energy, or still regrowing). */
  "seed:refused": { speciesId: string; reason: SeedRefusal; cost: number; balance: number };
  /** A seed card finished regrowing. */
  "seed:ready": { speciesId: string };
}
