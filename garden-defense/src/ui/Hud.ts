import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { CellCoord } from "../grid/GridLayout.ts";

const SPROUT_ICON = `
<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <path d="M16 29V15" stroke="#3f9e3f" stroke-width="3.2" stroke-linecap="round" fill="none"/>
  <path d="M16 17C16 10 11 6.5 4.5 7c0 7 4.5 10.5 11.5 10z" fill="#7fd65a" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
  <path d="M16 14.5c0-6 4.5-9.5 11.5-9.5 0 6.8-4.6 10-11.5 9.5z" fill="#9be86d" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
</svg>`;

/**
 * Lightweight DOM overlay: title badge and a tile read-out. It only listens to
 * game events, so it can be swapped for a richer UI (seed tray, resources,
 * wave timer) without touching the 3D code.
 */
export class Hud {
  readonly root: HTMLElement;
  private readonly readout: HTMLElement;
  private readonly readoutLabel: HTMLElement;
  private readonly readoutValue: HTMLElement;
  private hovered: CellCoord | null = null;
  private selected: CellCoord | null = null;
  private readonly unsubscribe: (() => void)[] = [];

  constructor(parent: HTMLElement, events: EventBus<GameEvents>) {
    this.root = document.createElement("div");
    this.root.className = "hud";
    this.root.innerHTML = `
      <header class="hud-top">
        <div class="badge title-badge">
          <span class="badge-icon">${SPROUT_ICON}</span>
          <span class="title-text">Sprout Siege</span>
        </div>
        <div class="badge tag-badge">Environment prototype</div>
      </header>
      <footer class="hud-bottom">
        <div class="readout" role="status" aria-live="polite">
          <span class="readout-label"></span>
          <span class="readout-value"></span>
        </div>
        <div class="hint">Click or tap a tile to select it · Arrow keys move · Esc clears</div>
        <div class="rotate-hint">Turn your phone sideways for a bigger garden</div>
      </footer>`;
    parent.appendChild(this.root);
    this.readout = this.root.querySelector(".readout")!;
    this.readoutLabel = this.root.querySelector(".readout-label")!;
    this.readoutValue = this.root.querySelector(".readout-value")!;

    this.unsubscribe.push(
      events.on("tile:hover", ({ cell }) => {
        this.hovered = cell;
        this.render();
      }),
      events.on("tile:select", ({ cell }) => {
        this.selected = cell;
        this.render();
      }),
    );
    this.render();
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    this.root.remove();
  }

  private render(): void {
    // Hover wins while pointing, so the player can compare with the selection.
    const cell = this.hovered ?? this.selected;
    const mode = this.hovered ? "hover" : this.selected ? "selected" : "idle";
    this.readout.dataset.mode = mode;
    if (!cell) {
      this.readoutLabel.textContent = "Garden";
      this.readoutValue.textContent = "Point at a tile";
      return;
    }
    this.readoutLabel.textContent = mode === "hover" ? "Tile" : "Selected";
    this.readoutValue.textContent = `Lane ${cell.row + 1} · Column ${cell.col + 1}`;
  }
}
