import type { CellCoord } from "../grid/GridLayout.ts";
import type { TileRecord } from "../grid/GridModel.ts";

/**
 * Every event the game can emit. Add new entries here as systems arrive
 * (e.g. "plant:placed", "enemy:spawned", "wave:started").
 */
export interface GameEvents {
  /** The tile under the pointer changed. `null` when the pointer leaves the field. */
  "tile:hover": { cell: CellCoord | null; tile: TileRecord | null };
  /** A tile was chosen by click, tap or keyboard. `null` clears the selection. */
  "tile:select": { cell: CellCoord | null; tile: TileRecord | null; source: "pointer" | "keyboard" };
}
