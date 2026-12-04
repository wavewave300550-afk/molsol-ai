import type { Material, Mesh, Object3D } from "three";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { GridInteraction } from "../grid/GridInteraction.ts";
import type { CellCoord, GridLayout } from "../grid/GridLayout.ts";
import type { GridView } from "../grid/GridView.ts";
import type { TileMarkers } from "../grid/TileMarkers.ts";
import type { SeedShop } from "../economy/SeedShop.ts";
import { damp } from "../utils/math.ts";
import type { PlantRegistry } from "./PlantRegistry.ts";
import type { PlantSystem } from "./PlantSystem.ts";
import type { PlantModel } from "./types.ts";

export interface PlantPlacementOptions {
  plants: PlantSystem;
  registry: PlantRegistry;
  interaction: GridInteraction;
  view: GridView;
  markers: TileMarkers;
  events: EventBus<GameEvents>;
  layout: GridLayout;
  /** Where the placement preview ("ghost") is drawn. */
  layer: Object3D;
  /**
   * Pays for seeds. With a shop, a card can only be picked up when it is
   * affordable and regrown, and planting goes through the shop (charged only
   * once the plant is in the ground). Without one, planting is free.
   */
  shop?: Pick<SeedShop, "request" | "check" | "buy">;
  keyboardTarget?: Window | HTMLElement;
}

/**
 * The planting flow, independent of any one species:
 * 1. pick a seed (card tap, or number key) to arm it;
 * 2. a translucent preview follows the pointer over empty tiles, with a
 *    green frame (plantable) or red frame (taken);
 * 3. tap/click/Enter on a tile plants it; a taken tile shakes and says no.
 * Tapping off the lawn or pressing Esc puts the seed back. When nothing is
 * armed, tapping a plant pokes it. With a shop, unaffordable or regrowing
 * seeds can't be picked up, and the seed is paid for only once it is planted.
 */
export class PlantPlacement implements System {
  private readonly o: PlantPlacementOptions;
  private armedId: string | null = null;
  private ghost: { speciesId: string; model: PlantModel } | null = null;
  /** Translucent copies of the plant's own materials, so the preview shows the real plant. */
  private ghostMaterials: Material[] = [];
  private ghostAlpha = 0;
  private ghostVisible = false;
  private hovered: CellCoord | null = null;
  private keyboardCell: CellCoord | null = null;
  private readonly abort = new AbortController();
  private enabledState = true;

  constructor(options: PlantPlacementOptions) {
    this.o = options;
    options.interaction.tapHandler = (cell) => this.onTap(cell);
    // Pick plants by their bodies only when not planting; while planting,
    // the tile under the finger is what matters.
    options.interaction.setObjectPicker((raycaster) => (this.armedId ? null : options.plants.pick(raycaster)));
    options.events.on("tile:hover", ({ cell }) => {
      this.hovered = cell;
      this.refresh();
    });
    options.events.on("tile:select", ({ cell, source }) => {
      if (source === "keyboard") this.keyboardCell = cell;
      this.refresh();
    });
    const target = options.keyboardTarget ?? window;
    target.addEventListener("keydown", this.onKey as EventListener, { signal: this.abort.signal });
  }

  /** Whether seeds can be picked up (off while paused or between levels; turning it off drops the seed in hand). */
  get enabled(): boolean {
    return this.enabledState;
  }

  set enabled(value: boolean) {
    if (value === this.enabledState) return;
    if (!value) this.arm(null);
    this.enabledState = value;
  }

  /** The species currently in hand, or null. */
  get armed(): string | null {
    return this.armedId;
  }

  arm(speciesId: string | null): void {
    if (speciesId && (!this.enabledState || !this.o.registry.get(speciesId))) return;
    if (speciesId === this.armedId) return;
    // Not enough energy, or the card is still regrowing: the shop tells the player.
    if (speciesId && this.o.shop && !this.o.shop.request(speciesId)) return;
    this.armedId = speciesId;
    if (speciesId) this.ensureGhost(speciesId);
    this.o.events.emit("seed:armed", { speciesId });
    this.refresh();
  }

  toggle(speciesId: string): void {
    this.arm(this.armedId === speciesId ? null : speciesId);
  }

  update(dt: number, elapsed: number): void {
    // A seed in hand that can no longer be paid for goes back in the tray.
    if (this.armedId && this.o.shop?.check(this.armedId)) this.arm(null);
    this.ghostAlpha = damp(this.ghostAlpha, this.ghostVisible ? 1 : 0, 14, dt);
    if (!this.ghost) return;
    const root = this.ghost.model.root;
    root.visible = this.ghostAlpha > 0.02;
    if (!root.visible) return;
    const opacity = this.ghostAlpha * (0.66 + Math.sin(elapsed * 4) * 0.08);
    for (const m of this.ghostMaterials) m.opacity = opacity;
    const size = this.o.registry.get(this.ghost.speciesId)?.fieldScale ?? 1;
    root.scale.setScalar(size * (0.92 + this.ghostAlpha * 0.08));
    this.ghost.model.update(dt, elapsed);
  }

  dispose(): void {
    this.abort.abort();
    this.ghost?.model.dispose();
    this.ghostMaterials.forEach((m) => m.dispose());
  }

  private onTap(cell: CellCoord | null): boolean {
    const { plants } = this.o;
    if (!this.armedId) {
      if (cell && plants.at(cell)) plants.poke(cell);
      return false; // still select the tile as usual
    }
    if (!cell) {
      this.arm(null); // tapped off the lawn: put the seed back
      return true;
    }
    const result = this.o.shop ? this.o.shop.buy(this.armedId, cell) : plants.plant(this.armedId, cell);
    if (result.ok) {
      // The real plant takes over from the preview immediately.
      this.ghostAlpha = 0;
      if (this.ghost) this.ghost.model.root.visible = false;
      this.arm(null);
    } else if (result.reason === "energy" || result.reason === "cooldown") {
      this.arm(null); // can't pay any more: the seed goes back
    } else {
      this.o.view.shake(cell);
    }
    this.refresh();
    return true;
  }

  private target(): CellCoord | null {
    return this.hovered ?? this.keyboardCell;
  }

  private refresh(): void {
    const target = this.armedId ? this.target() : null;
    const valid = !!target && !!this.armedId && this.o.plants.check(this.armedId, target) === null;
    this.o.markers.setHoverTone(!this.armedId || !target ? "neutral" : valid ? "valid" : "invalid");
    this.ghostVisible = valid;
    if (valid && this.ghost && target) {
      const c = this.o.layout.cellCenter(target);
      const root = this.ghost.model.root;
      root.position.set(c.x, c.y, c.z);
      root.rotation.y = this.o.plants.facingFor(target);
    }
  }

  private ensureGhost(speciesId: string): void {
    if (this.ghost?.speciesId === speciesId) return;
    this.ghost?.model.dispose();
    this.ghostMaterials.forEach((m) => m.dispose());
    this.ghostMaterials = [];
    const model = this.o.registry.require(speciesId).createModel();
    model.root.name = "planting-ghost";
    const copies = new Map<Material, Material>();
    model.root.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const original = mesh.material as Material;
      let copy = copies.get(original);
      if (!copy) {
        copy = original.clone();
        copy.transparent = true;
        copy.opacity = 0;
        copies.set(original, copy);
        this.ghostMaterials.push(copy);
      }
      mesh.material = copy;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 5;
    });
    model.root.visible = false;
    this.o.layer.add(model.root);
    this.ghost = { speciesId, model };
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!this.enabledState) return;
    if (e.code === "Escape" && this.armedId) {
      // Consumed: Esc puts the seed back rather than pausing the game.
      e.preventDefault();
      this.arm(null);
      return;
    }
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      const species = this.o.registry.list()[Number(digit[1]) - 1];
      if (species) {
        e.preventDefault();
        this.toggle(species.id);
      }
    }
  };
}
