import { Color, Group, Mesh, type MeshToonMaterial } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GRID_CONFIG, INTERACTION_CONFIG } from "../config.ts";
import type { System } from "../core/System.ts";
import { uniqueToon } from "../render/materials.ts";
import { PALETTE } from "../theme/palette.ts";
import { disposeObject } from "../utils/dispose.ts";
import { damp } from "../utils/math.ts";
import { createFieldBed } from "./FieldBed.ts";
import { type CellCoord, type GridLayout, sameCell } from "./GridLayout.ts";

interface TileVisual {
  readonly cell: CellCoord;
  readonly mesh: Mesh;
  readonly material: MeshToonMaterial;
  readonly baseColor: Color;
  hover: number;
  select: number;
  lane: number;
  /** 1 right after a tap, decays to 0: drives the little pop animation. */
  pop: number;
}

const POP_DURATION = 0.32;
const _color = new Color();
const _hover = new Color(PALETTE.tileHover);
const _selected = new Color(PALETTE.tileSelected);

/**
 * Renders the 5x9 lawn: one rounded block per tile in a checkerboard of two
 * greens, sitting on a raised bed. Tiles animate smoothly between their
 * normal, hovered, selected and "same lane as hover" looks.
 */
export class GridView implements System {
  readonly root = new Group();
  private readonly tiles: TileVisual[] = [];
  private readonly baseY: number;
  private hovered: CellCoord | null = null;
  private selected: CellCoord | null = null;

  private readonly layout: GridLayout;

  constructor(layout: GridLayout) {
    this.layout = layout;
    this.root.name = "grid";
    this.root.add(createFieldBed(layout));

    const size = layout.tileSize - GRID_CONFIG.tileGap;
    const geometry = new RoundedBoxGeometry(size, GRID_CONFIG.tileHeight, size, 3, GRID_CONFIG.tileRadius);
    this.baseY = GRID_CONFIG.bedHeight + GRID_CONFIG.tileHeight / 2;

    for (const cell of layout.cells()) {
      const baseColor = new Color((cell.row + cell.col) % 2 === 0 ? PALETTE.tileLight : PALETTE.tileDark);
      const material = uniqueToon(baseColor);
      const mesh = new Mesh(geometry, material);
      const center = layout.cellCenter(cell);
      mesh.position.set(center.x, this.baseY, center.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `tile-${cell.row}-${cell.col}`;
      mesh.userData.cell = cell;
      this.root.add(mesh);
      this.tiles.push({ cell, mesh, material, baseColor, hover: 0, select: 0, lane: 0, pop: 0 });
    }
  }

  setHovered(cell: CellCoord | null): void {
    this.hovered = cell;
  }

  setSelected(cell: CellCoord | null): void {
    this.selected = cell;
  }

  /** Plays the tap "pop" on a tile. */
  pop(cell: CellCoord): void {
    const tile = this.tile(cell);
    if (tile) tile.pop = 1;
  }

  /** Current (animated) height of a tile's top face. */
  surfaceY(cell: CellCoord): number {
    const tile = this.tile(cell);
    const y = tile ? tile.mesh.position.y : this.baseY;
    return y + GRID_CONFIG.tileHeight / 2;
  }

  /** The tile mesh for a cell, e.g. to parent a plant to it later. */
  tileMesh(cell: CellCoord): Mesh | null {
    return this.tile(cell)?.mesh ?? null;
  }

  update(dt: number): void {
    const rate = INTERACTION_CONFIG.smoothing;
    for (const tile of this.tiles) {
      const isHover = sameCell(tile.cell, this.hovered);
      const isSelected = sameCell(tile.cell, this.selected);
      const inLane = !!this.hovered && this.hovered.row === tile.cell.row && !isHover;

      tile.hover = damp(tile.hover, isHover ? 1 : 0, rate, dt);
      tile.select = damp(tile.select, isSelected ? 1 : 0, rate, dt);
      tile.lane = damp(tile.lane, inLane ? 1 : 0, rate * 0.7, dt);
      tile.pop = Math.max(0, tile.pop - dt / POP_DURATION);

      const lift = Math.max(tile.hover, tile.select) * INTERACTION_CONFIG.hoverLift;
      const popOffset = Math.sin(tile.pop * Math.PI) * 0.16;
      tile.mesh.position.y = this.baseY + lift + popOffset;

      _color
        .copy(tile.baseColor)
        .lerp(_hover, tile.lane * 0.12)
        .lerp(_hover, tile.hover * 0.42)
        .lerp(_selected, tile.select * 0.45);
      tile.material.color.copy(_color);
    }
  }

  dispose(): void {
    disposeObject(this.root);
  }

  private tile(cell: CellCoord): TileVisual | undefined {
    return this.layout.inBounds(cell) ? this.tiles[this.layout.indexOf(cell)] : undefined;
  }
}
