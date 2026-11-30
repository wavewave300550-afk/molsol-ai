import type { CellCoord, GridLayout } from "./GridLayout.ts";

/**
 * Game-state side of the grid: what occupies each tile. It knows nothing about
 * rendering, so placement rules and save/load can be tested on their own.
 *
 * `T` is whatever later systems put on a tile (a plant, an obstacle, ...).
 */
export class GridModel<T = unknown> {
  private readonly occupants: (T | null)[];

  readonly layout: GridLayout;

  constructor(layout: GridLayout) {
    this.layout = layout;
    this.occupants = new Array<T | null>(layout.cellCount).fill(null);
  }

  get(cell: CellCoord): T | null {
    this.assert(cell);
    return this.occupants[this.layout.indexOf(cell)] ?? null;
  }

  isEmpty(cell: CellCoord): boolean {
    return this.get(cell) === null;
  }

  /** Places `occupant` on an empty tile. Returns `false` if the tile is taken. */
  place(cell: CellCoord, occupant: T): boolean {
    if (!this.isEmpty(cell)) return false;
    this.occupants[this.layout.indexOf(cell)] = occupant;
    return true;
  }

  /** Empties a tile and returns what was there. */
  remove(cell: CellCoord): T | null {
    const previous = this.get(cell);
    this.occupants[this.layout.indexOf(cell)] = null;
    return previous;
  }

  /** Occupants in one lane, ordered from the house (col 0) towards the enemy side. */
  lane(row: number): (T | null)[] {
    if (!Number.isInteger(row) || row < 0 || row >= this.layout.rows) {
      throw new RangeError(`Row ${row} is outside the grid`);
    }
    return this.occupants.slice(row * this.layout.cols, (row + 1) * this.layout.cols);
  }

  forEachOccupied(fn: (occupant: T, cell: CellCoord) => void): void {
    this.occupants.forEach((occupant, index) => {
      if (occupant !== null) fn(occupant, this.layout.cellAt(index));
    });
  }

  clear(): void {
    this.occupants.fill(null);
  }

  private assert(cell: CellCoord): void {
    if (!this.layout.inBounds(cell)) {
      throw new RangeError(`Cell (${cell.row}, ${cell.col}) is outside the grid`);
    }
  }
}
