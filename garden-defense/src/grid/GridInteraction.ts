import type { Camera } from "three";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import { type CellCoord, type GridLayout, sameCell } from "./GridLayout.ts";
import type { GridModel, TileRecord } from "./GridModel.ts";
import type { GridView } from "./GridView.ts";
import { TilePicker } from "./TilePicker.ts";
import type { TileMarkers } from "./TileMarkers.ts";
import type { TileRipple } from "./TileRipple.ts";

export interface GridInteractionOptions {
  layout: GridLayout;
  /** Tile records (row, column, world position) sent with every event. */
  model: GridModel;
  view: GridView;
  markers: TileMarkers;
  ripple?: TileRipple;
  events: EventBus<GameEvents>;
  /** Element that receives pointer input (the canvas). */
  element: HTMLElement;
  camera: Camera;
  /** Where to listen for arrow keys. Defaults to `window`. */
  keyboardTarget?: Window | HTMLElement;
}

const KEY_STEPS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  KeyW: [-1, 0],
  KeyS: [1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
};

/**
 * Owns the hover/selection state of the grid. Input comes in from the pointer
 * picker and the keyboard; visuals are pushed to the grid view and markers;
 * every change is announced on the event bus for other systems and the UI.
 */
export class GridInteraction {
  private hoveredCell: CellCoord | null = null;
  private selectedCell: CellCoord | null = null;
  private readonly picker: TilePicker;
  /**
   * Gets first say on every tap/activation. Return true to consume it (e.g.
   * planting a seed) so it does not also change the selection.
   */
  tapHandler: ((cell: CellCoord | null, source: GameEvents["tile:select"]["source"]) => boolean) | null = null;
  /**
   * Asked before the tap handler (e.g. to collect something hovering over the
   * tile with the keyboard). Return true to consume the tap.
   */
  beforeTap: ((cell: CellCoord | null, source: GameEvents["tile:select"]["source"]) => boolean) | null = null;
  private readonly abort = new AbortController();
  private enabledState = true;

  private readonly options: GridInteractionOptions;

  constructor(options: GridInteractionOptions) {
    this.options = options;
    this.picker = new TilePicker(options.element, options.camera, options.layout, {
      onHover: (cell) => this.hover(cell),
      onTap: (cell) => this.activate(cell, "pointer"),
    });
    const target = options.keyboardTarget ?? window;
    target.addEventListener("keydown", this.onKey as EventListener, { signal: this.abort.signal });
  }

  /**
   * Whether the field takes input at all. Turning it off (pause, menus,
   * the end of a level) drops the hover and the selection and ignores
   * pointer and keyboard input until it is turned back on.
   */
  get enabled(): boolean {
    return this.enabledState;
  }

  set enabled(value: boolean) {
    if (value === this.enabledState) return;
    this.enabledState = value;
    this.picker.enabled = value;
    if (!value) {
      this.hover(null);
      this.select(null, "keyboard");
    }
  }

  /** Lets other systems pick things standing on tiles before the tile plane. */
  setObjectPicker(picker: TilePicker["objectPicker"]): void {
    this.picker.objectPicker = picker;
  }

  /**
   * Lets something floating above the field (collectibles) grab presses
   * before they reach tiles and plants.
   */
  setPressInterceptor(interceptor: TilePicker["pressInterceptor"]): void {
    this.picker.pressInterceptor = interceptor;
  }

  /** A tap or Enter on a cell: offered to the tap handler, otherwise selects it. */
  activate(cell: CellCoord | null, source: GameEvents["tile:select"]["source"]): void {
    if (this.beforeTap?.(cell, source)) return;
    if (this.tapHandler?.(cell, source)) return;
    this.select(cell, source);
  }

  get hovered(): CellCoord | null {
    return this.hoveredCell;
  }

  get selected(): CellCoord | null {
    return this.selectedCell;
  }

  /** The selected tile's record (row, column, world position), if any. */
  get selectedTile(): TileRecord | null {
    return this.selectedCell ? this.options.model.tile(this.selectedCell) : null;
  }

  hover(cell: CellCoord | null): void {
    if (sameCell(cell, this.hoveredCell)) return;
    this.hoveredCell = cell;
    this.options.view.setHovered(cell);
    this.options.markers.setHovered(cell);
    this.options.events.emit("tile:hover", { cell, tile: cell ? this.options.model.tile(cell) : null });
  }

  select(cell: CellCoord | null, source: GameEvents["tile:select"]["source"]): void {
    if (cell && !this.options.layout.inBounds(cell)) return;
    if (cell) {
      this.options.view.pop(cell);
      this.options.ripple?.spawn(cell, this.options.view.surfaceY(cell));
    }
    if (sameCell(cell, this.selectedCell)) return;
    this.selectedCell = cell;
    this.options.view.setSelected(cell);
    this.options.markers.setSelected(cell);
    this.options.events.emit("tile:select", { cell, tile: cell ? this.options.model.tile(cell) : null, source });
  }

  /** Moves the selection by whole tiles, starting from the hovered or centre tile. */
  moveSelection(dRow: number, dCol: number): void {
    const { layout } = this.options;
    const from = this.selectedCell ?? this.hoveredCell;
    if (!from) {
      this.select({ row: Math.floor(layout.rows / 2), col: Math.floor(layout.cols / 2) }, "keyboard");
      return;
    }
    this.select(layout.clamp({ row: from.row + dRow, col: from.col + dCol }), "keyboard");
  }

  dispose(): void {
    this.abort.abort();
    this.picker.dispose();
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.enabledState || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const step = KEY_STEPS[e.code];
    if (step) {
      e.preventDefault();
      this.moveSelection(step[0], step[1]);
    } else if (e.code === "Escape" && this.selectedCell) {
      // Consumed: Esc clears the selection first (the next Esc pauses).
      e.preventDefault();
      this.select(null, "keyboard");
    } else if ((e.code === "Enter" || e.code === "Space") && (this.selectedCell || this.hoveredCell)) {
      e.preventDefault();
      this.activate(this.selectedCell ?? this.hoveredCell, "keyboard");
    }
  };
}
