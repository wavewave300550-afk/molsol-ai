import { type Camera, Plane, Raycaster, Vector2, Vector3 } from "three";
import { INTERACTION_CONFIG } from "../config.ts";
import type { CellCoord, GridLayout } from "./GridLayout.ts";

export interface TilePickerHandlers {
  /** The tile under the pointer, or `null` when it is off the field. */
  onHover(cell: CellCoord | null): void;
  /** A click or tap (not a drag). `cell` is `null` when it landed off the field. */
  onTap(cell: CellCoord | null): void;
}

/**
 * Turns mouse, pen and touch input into grid cells.
 *
 * It intersects the pointer ray with the flat plane at tile height and maps the
 * hit through `GridLayout.worldToCell`. That is cheaper than raycasting every
 * tile mesh, never flickers in the gaps between tiles, and keeps working once
 * plants and enemies stand on the tiles.
 */
export class TilePicker {
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly hit = new Vector3();
  private readonly plane: Plane;
  private press: { id: number; x: number; y: number; moved: boolean; grabbed: boolean } | null = null;
  /**
   * Optional picker for things standing on tiles (plants). It is asked first,
   * so tapping a plant's head picks that plant's tile, not the tile behind it.
   */
  objectPicker: ((raycaster: Raycaster) => CellCoord | null) | null = null;
  /**
   * Gets first look at every press (and at the pointer while it is held
   * down, so a swipe can sweep things up). Return true when something was
   * grabbed, e.g. a collectible: that press then never becomes a tile tap.
   */
  pressInterceptor: ((raycaster: Raycaster) => boolean) | null = null;
  /** When false, pointer input is ignored entirely (paused, menus up). */
  enabled = true;
  private readonly abort = new AbortController();

  private readonly element: HTMLElement;
  private readonly camera: Camera;
  private readonly layout: GridLayout;
  private readonly handlers: TilePickerHandlers;

  constructor(element: HTMLElement, camera: Camera, layout: GridLayout, handlers: TilePickerHandlers) {
    this.element = element;
    this.camera = camera;
    this.layout = layout;
    this.handlers = handlers;
    this.plane = new Plane(new Vector3(0, 1, 0), -layout.surfaceY);
    const opts = { signal: this.abort.signal };
    element.addEventListener("pointermove", this.onMove, opts);
    element.addEventListener("pointerdown", this.onDown, opts);
    element.addEventListener("pointerup", this.onUp, opts);
    element.addEventListener("pointercancel", this.onCancel, opts);
    element.addEventListener("pointerleave", this.onLeave, opts);
  }

  /** Cell under a point in client (CSS pixel) coordinates. */
  cellAtClient(clientX: number, clientY: number): CellCoord | null {
    if (!this.aim(clientX, clientY)) return null;
    const object = this.objectPicker?.(this.raycaster);
    if (object) return object;
    if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return null;
    return this.layout.worldToCell(this.hit.x, this.hit.z);
  }

  dispose(): void {
    this.abort.abort();
  }

  /** Points the raycaster through a client (CSS pixel) position. */
  private aim(clientX: number, clientY: number): boolean {
    const rect = this.element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return true;
  }

  /** Offers the pointer position to the press interceptor. */
  private intercept(clientX: number, clientY: number): boolean {
    return !!this.pressInterceptor && this.aim(clientX, clientY) && this.pressInterceptor(this.raycaster);
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (this.press && this.press.id === e.pointerId) {
      const dx = e.clientX - this.press.x;
      const dy = e.clientY - this.press.y;
      if (dx * dx + dy * dy > INTERACTION_CONFIG.tapSlop ** 2) this.press.moved = true;
      // Swiping over a collectible while pressed grabs it too.
      if (this.intercept(e.clientX, e.clientY)) this.press.grabbed = true;
    }
    // Touch has no hover; only track it while the finger is down.
    if (e.pointerType === "touch" && !this.press) return;
    this.hover(this.cellAtClient(e.clientX, e.clientY));
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !this.enabled) return;
    // Collect on press, not release: floating things are easier to catch.
    const grabbed = this.intercept(e.clientX, e.clientY);
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, grabbed };
    if (!grabbed) this.hover(this.cellAtClient(e.clientX, e.clientY));
  };

  private readonly onUp = (e: PointerEvent): void => {
    const press = this.press;
    this.press = null;
    if (!press || press.id !== e.pointerId || !this.enabled) return;
    if (!press.moved && !press.grabbed) this.handlers.onTap(this.cellAtClient(e.clientX, e.clientY));
    if (e.pointerType === "touch") this.hover(null);
  };

  private readonly onCancel = (): void => {
    this.press = null;
    this.hover(null);
  };

  private readonly onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== "touch") this.hover(null);
  };

  private hover(cell: CellCoord | null): void {
    this.element.style.cursor = cell ? "pointer" : "default";
    this.handlers.onHover(cell);
  }
}
