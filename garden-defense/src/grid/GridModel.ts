import type { CellCoord, GridLayout } from "./GridLayout.ts";

/** Everything gameplay needs to know about one planting tile. */
export interface TileRecord {
  /** Stable id such as "r2c5" (row 2, column 5), handy for saves and logs. */
  readonly id: string;
  /** Lane, 0 = back row (furthest from the camera). */
  readonly row: number;
  /** Column, 0 = next to the house, last = next to the enemy gate. */
  readonly col: number;
  /** Row-major index into flat arrays. */
  readonly index: number;
  /** World position of the centre of the tile's top surface. */
  readonly center: Readonly<{ x: number; y: number; z: number }>;
  /** Whether something may be planted here. All tiles start plantable. */
  plantable: boolean;
}

export const tileId = (cell: CellCoord): string => `r${cell.row}c${cell.col}`;

/**
 * Game-state side of the grid: one record per tile (coordinates, world
 * position, flags) plus what occupies it. It knows nothing about rendering,
 * so placement rules and save/load can be tested on their own.
 *
 * `T` is whatever later systems put on a tile (a plant, an obstacle, ...).
 */
export class GridModel<T = unknown> {
  readonly layout: GridLayout;
  readonly tiles: readonly TileRecord[];
  private readonly occupants: (T | null)[];

  constructor(layout: GridLayout) {
    this.layout = layout;
    this.occupants = new Array<T | null>(layout.cellCount).fill(null);
    const tiles: TileRecord[] = [];
    for (const cell of layout.cells()) {
      const c = layout.cellCenter(cell);
      tiles.push({
        id: tileId(cell),
        row: cell.row,
        col: cell.col,
        index: layout.indexOf(cell),
        center: Object.freeze({ x: c.x, y: c.y, z: c.z }),
        plantable: true,
      });
    }
    this.tiles = tiles;
  }

  /** The record for a cell. Throws for cells off the grid. */
  tile(cell: CellCoord): TileRecord {
    this.assert(cell);
    return this.tiles[this.layout.indexOf(cell)]!;
  }

  /** Looks a tile up by its id ("r2c5"); `undefined` if there is none. */
  tileById(id: string): TileRecord | undefined {
    const match = /^r(\d+)c(\d+)$/.exec(id);
    if (!match) return undefined;
    const cell = { row: Number(match[1]), col: Number(match[2]) };
    return this.layout.inBounds(cell) ? this.tile(cell) : undefined;
  }

  get(cell: CellCoord): T | null {
    this.assert(cell);
    return this.occupants[this.layout.indexOf(cell)] ?? null;
  }

  isEmpty(cell: CellCoord): boolean {
    return this.get(cell) === null;
  }

  /** True when the tile is plantable and empty. */
  canPlant(cell: CellCoord): boolean {
    return this.tile(cell).plantable && this.isEmpty(cell);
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

  forEachOccupied(fn: (occupant: T, tile: TileRecord) => void): void {
    this.occupants.forEach((occupant, index) => {
      if (occupant !== null) fn(occupant, this.tiles[index]!);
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
