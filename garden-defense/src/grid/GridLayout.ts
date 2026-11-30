import { Vector3 } from "three";

export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

/** Axis-aligned rectangle on the ground plane (X/Z). */
export interface GroundRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface GridLayoutOptions {
  rows: number;
  cols: number;
  tileSize: number;
  /** World position of the grid's centre on the ground plane. */
  centerX?: number;
  centerZ?: number;
  /** Height of the tile tops; entities stand on this. */
  surfaceY?: number;
}

export const cellKey = (cell: CellCoord): string => `${cell.row}:${cell.col}`;

export const sameCell = (a: CellCoord | null, b: CellCoord | null): boolean =>
  a === b || (!!a && !!b && a.row === b.row && a.col === b.col);

/**
 * Pure geometry of the playfield: converts between grid cells and world space.
 *
 * Orientation: columns run along +X (col 0 is next to the house on the left,
 * the last column touches the enemy path on the right). Rows run along +Z
 * (row 0 is the back row, furthest from the camera). Each row is a lane.
 */
export class GridLayout {
  readonly rows: number;
  readonly cols: number;
  readonly tileSize: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly surfaceY: number;

  constructor(options: GridLayoutOptions) {
    if (options.rows < 1 || options.cols < 1) throw new Error("Grid needs at least one row and column");
    if (options.tileSize <= 0) throw new Error("tileSize must be positive");
    this.rows = options.rows;
    this.cols = options.cols;
    this.tileSize = options.tileSize;
    this.centerX = options.centerX ?? 0;
    this.centerZ = options.centerZ ?? 0;
    this.surfaceY = options.surfaceY ?? 0;
  }

  get width(): number {
    return this.cols * this.tileSize;
  }

  get depth(): number {
    return this.rows * this.tileSize;
  }

  get cellCount(): number {
    return this.rows * this.cols;
  }

  get bounds(): GroundRect {
    return {
      minX: this.centerX - this.width / 2,
      maxX: this.centerX + this.width / 2,
      minZ: this.centerZ - this.depth / 2,
      maxZ: this.centerZ + this.depth / 2,
    };
  }

  inBounds(cell: CellCoord): boolean {
    return (
      Number.isInteger(cell.row) &&
      Number.isInteger(cell.col) &&
      cell.row >= 0 &&
      cell.row < this.rows &&
      cell.col >= 0 &&
      cell.col < this.cols
    );
  }

  /** Row-major index, handy for flat arrays. */
  indexOf(cell: CellCoord): number {
    return cell.row * this.cols + cell.col;
  }

  cellAt(index: number): CellCoord {
    return { row: Math.floor(index / this.cols), col: index % this.cols };
  }

  /** World X of a column's centre line. */
  columnX(col: number): number {
    return this.bounds.minX + (col + 0.5) * this.tileSize;
  }

  /** World Z of a lane's centre line. */
  laneZ(row: number): number {
    return this.bounds.minZ + (row + 0.5) * this.tileSize;
  }

  /** Centre of a tile's top surface. */
  cellCenter(cell: CellCoord, target = new Vector3()): Vector3 {
    return target.set(this.columnX(cell.col), this.surfaceY, this.laneZ(cell.row));
  }

  /** The cell containing a ground position, or `null` when it is off the field. */
  worldToCell(x: number, z: number): CellCoord | null {
    const b = this.bounds;
    if (x < b.minX || x >= b.maxX || z < b.minZ || z >= b.maxZ) return null;
    const col = Math.min(this.cols - 1, Math.floor((x - b.minX) / this.tileSize));
    const row = Math.min(this.rows - 1, Math.floor((z - b.minZ) / this.tileSize));
    return { row, col };
  }

  clamp(cell: CellCoord): CellCoord {
    return {
      row: Math.min(this.rows - 1, Math.max(0, Math.round(cell.row))),
      col: Math.min(this.cols - 1, Math.max(0, Math.round(cell.col))),
    };
  }

  /** Every cell in row-major order. */
  *cells(): Generator<CellCoord> {
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) yield { row, col };
    }
  }
}
