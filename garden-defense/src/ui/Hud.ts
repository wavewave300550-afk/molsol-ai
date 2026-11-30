import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { TileRecord } from "../grid/GridModel.ts";

const SPROUT_ICON = `
<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <path d="M16 29V15" stroke="#3f9e3f" stroke-width="3.2" stroke-linecap="round" fill="none"/>
  <path d="M16 17C16 10 11 6.5 4.5 7c0 7 4.5 10.5 11.5 10z" fill="#7fd65a" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
  <path d="M16 14.5c0-6 4.5-9.5 11.5-9.5 0 6.8-4.6 10-11.5 9.5z" fill="#9be86d" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
</svg>`;

/**
 * Lightweight DOM overlay: title badge and a tile read-out. It only listens to
 * game events, so it can be swapped for a richer UI (seed tray, resources,
 * wave timer) without touching the 3D code. On short landscape phones it
 * switches to a compact single top row so the lawn gets the full height.
 */
export class Hud {
  readonly root: HTMLElement;
  private readonly readout: HTMLElement;
  private readonly readoutLabel: HTMLElement;
  private readonly readoutValue: HTMLElement;
  private hovered: TileRecord | null = null;
  private selected: TileRecord | null = null;
  private readonly unsubscribe: (() => void)[] = [];

  constructor(parent: HTMLElement, events: EventBus<GameEvents>) {
    this.root = document.createElement("div");
    this.root.className = "hud";
    this.root.innerHTML = `
      <div class="badge title-badge">
        <span class="badge-icon">${SPROUT_ICON}</span>
        <span class="title-text">Sprout Siege</span>
      </div>
      <div class="badge tag-badge">Garden prototype</div>
      <div class="readout" role="status" aria-live="polite">
        <span class="readout-label"></span>
        <span class="readout-value"></span>
      </div>
      <div class="hint">Click or tap a tile to select it · Arrow keys move · Esc clears</div>
      <div class="rotate-hint">Turn your phone sideways for a bigger garden</div>`;
    const vignette = document.createElement("div");
    vignette.className = "vignette";
    parent.appendChild(vignette);
    parent.appendChild(this.root);
    this.readout = this.root.querySelector(".readout")!;
    this.readoutLabel = this.root.querySelector(".readout-label")!;
    this.readoutValue = this.root.querySelector(".readout-value")!;

    this.unsubscribe.push(
      events.on("tile:hover", ({ tile }) => {
        this.hovered = tile;
        this.render();
      }),
      events.on("tile:select", ({ tile }) => {
        this.selected = tile;
        this.render();
      }),
    );
    this.render();
  }

  /**
   * Screen space (CSS px) the HUD covers along the top and bottom edges,
   * measured from the visible panels so the camera can keep tiles clear of it.
   */
  reservedSpace(): { top: number; bottom: number } {
    const host = this.root.getBoundingClientRect();
    let top = 0;
    let bottom = 0;
    for (const el of Array.from(this.root.children) as HTMLElement[]) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.top + r.height / 2 < host.top + host.height / 2) top = Math.max(top, r.bottom - host.top);
      else bottom = Math.max(bottom, host.bottom - r.top);
    }
    return { top, bottom };
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    this.root.remove();
  }

  private render(): void {
    // Hover wins while pointing, so the player can compare with the selection.
    const tile = this.hovered ?? this.selected;
    const mode = this.hovered ? "hover" : this.selected ? "selected" : "idle";
    this.readout.dataset.mode = mode;
    if (!tile) {
      this.readoutLabel.textContent = "Garden";
      this.readoutValue.textContent = "Pick a tile";
      return;
    }
    this.readoutLabel.textContent = mode === "hover" ? "Tile" : "Selected";
    this.readoutValue.textContent = `Row ${tile.row + 1} · Column ${tile.col + 1}`;
  }
}
