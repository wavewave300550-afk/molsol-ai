import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { TileRecord } from "../grid/GridModel.ts";

const SPROUT_ICON = `
<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
  <path d="M16 29V15" stroke="#3f9e3f" stroke-width="3.2" stroke-linecap="round" fill="none"/>
  <path d="M16 17C16 10 11 6.5 4.5 7c0 7 4.5 10.5 11.5 10z" fill="#7fd65a" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
  <path d="M16 14.5c0-6 4.5-9.5 11.5-9.5 0 6.8-4.6 10-11.5 9.5z" fill="#9be86d" stroke="#3f9e3f" stroke-width="2" stroke-linejoin="round"/>
</svg>`;

const SOUND_ON = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
</svg>`;
const SOUND_OFF = `
<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
</svg>`;

/**
 * Lightweight DOM overlay: title badge, a tile read-out and short messages
 * (planted, refused, tips). It only listens to game events, so it can be
 * swapped for a richer UI without touching the 3D code. On short landscape phones it
 * switches to a compact single top row so the lawn gets the full height.
 */
export interface HudOptions {
  /** Names what stands on a tile (e.g. "Seed Blaster"), or null if it is empty. */
  describeTile?: (tile: TileRecord) => string | null;
  /** Display name for a species id. */
  speciesName?: (speciesId: string) => string;
  /** Whether a seed in hand could go on this tile. */
  canPlant?: (speciesId: string, tile: TileRecord) => boolean;
  /** Sound on/off switch in the title badge (M on a keyboard). */
  sound?: { muted: () => boolean; setMuted: (muted: boolean) => void };
}

export class Hud {
  readonly root: HTMLElement;
  private readonly readout: HTMLElement;
  private readonly readoutLabel: HTMLElement;
  private readonly readoutValue: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly options: HudOptions;
  private hovered: TileRecord | null = null;
  private selected: TileRecord | null = null;
  private armed: string | null = null;
  private toastTimer = 0;
  private budTipShown = false;
  private budsCollected = 0;
  private readonly unsubscribe: (() => void)[] = [];
  private readonly soundButton: HTMLButtonElement | null = null;

  constructor(parent: HTMLElement, events: EventBus<GameEvents>, options: HudOptions = {}) {
    this.options = options;
    this.root = document.createElement("div");
    this.root.className = "hud";
    this.root.innerHTML = `
      <div class="badge title-badge">
        <span class="badge-icon">${SPROUT_ICON}</span>
        <span class="title-text">Sprout Siege</span>
        ${options.sound ? `<button type="button" class="sound-toggle"></button>` : ""}
      </div>
      <div class="badge tag-badge">Garden prototype</div>
      <div class="readout" role="status" aria-live="polite">
        <span class="readout-label"></span>
        <span class="readout-value"></span>
      </div>
      <div class="hint"></div>
      <div class="rotate-hint">Turn your phone sideways for a bigger garden</div>
      <div class="toast" role="status" aria-live="polite" data-transient></div>`;
    const vignette = document.createElement("div");
    vignette.className = "vignette";
    parent.appendChild(vignette);
    parent.appendChild(this.root);
    this.readout = this.root.querySelector(".readout")!;
    this.readoutLabel = this.root.querySelector(".readout-label")!;
    this.readoutValue = this.root.querySelector(".readout-value")!;
    this.hint = this.root.querySelector(".hint")!;
    this.toast = this.root.querySelector(".toast")!;
    this.soundButton = this.root.querySelector<HTMLButtonElement>(".sound-toggle");
    if (this.soundButton && options.sound) {
      const sound = options.sound;
      const toggle = () => {
        sound.setMuted(!sound.muted());
        this.renderSound();
      };
      this.soundButton.addEventListener("click", (e) => {
        e.stopPropagation();
        toggle();
      });
      const onKey = (e: KeyboardEvent) => {
        if (e.code !== "KeyM" || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        toggle();
      };
      window.addEventListener("keydown", onKey);
      this.unsubscribe.push(() => window.removeEventListener("keydown", onKey));
      this.renderSound();
    }

    this.unsubscribe.push(
      events.on("tile:hover", ({ tile }) => {
        this.hovered = tile;
        this.render();
      }),
      events.on("tile:select", ({ tile }) => {
        this.selected = tile;
        this.render();
      }),
      events.on("seed:armed", ({ speciesId }) => {
        this.armed = speciesId;
        this.render();
      }),
      events.on("plant:placed", ({ tile, speciesId }) => {
        this.show(`${this.name(speciesId)} planted in row ${tile.row + 1}, column ${tile.col + 1}`, "good");
        this.render();
      }),
      events.on("plant:rejected", ({ reason }) => {
        this.show(reason === "occupied" ? "That tile already has a plant" : "Nothing can grow there", "warn");
      }),
      events.on("seed:refused", ({ speciesId, reason, cost }) => {
        const name = this.name(speciesId);
        if (reason === "cooldown") this.show(`${name} is still regrowing`, "warn");
        else this.show(`Not enough Bloom Energy · ${name} costs ${cost}`, "warn");
      }),
      events.on("bloom:collected", () => {
        this.budsCollected++;
      }),
      // The first bud of a game gets a one-time tip, unless it has already been found.
      events.on("bloom:spawned", () => {
        if (this.budTipShown) return;
        this.budTipShown = true;
        window.setTimeout(() => {
          if (this.budsCollected === 0) this.show("Tap the glowing Bloom bud to collect energy", "tip", 3200);
        }, 1600);
      }),
    );
    this.render();
  }

  /**
   * Screen space (CSS px) the HUD covers along each edge, measured from the
   * visible panels so the camera can keep tiles clear of it. Panels hugging
   * the top or bottom count as bands; panels in the middle of a side (like a
   * seed column) count for that side.
   */
  reservedSpace(): { top: number; bottom: number; left: number; right: number } {
    const host = this.root.getBoundingClientRect();
    let top = 0;
    let bottom = 0;
    let left = 0;
    let right = 0;
    for (const el of Array.from(this.root.children) as HTMLElement[]) {
      if (el.hasAttribute("data-transient")) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cy = (r.top + r.bottom) / 2 - host.top;
      const cx = (r.left + r.right) / 2 - host.left;
      // Panels can say which edge they hug via a CSS custom property (--dock),
      // which media queries change; otherwise guess from where they sit.
      let dock = getComputedStyle(el).getPropertyValue("--dock").trim();
      if (!["top", "bottom", "left", "right"].includes(dock)) {
        const tall = r.height > host.height * 0.3;
        dock = !tall && cy < host.height * 0.3 ? "top" : !tall && cy > host.height * 0.7 ? "bottom" : cx < host.width / 2 ? "left" : "right";
      }
      if (dock === "top") top = Math.max(top, r.bottom - host.top);
      else if (dock === "bottom") bottom = Math.max(bottom, host.bottom - r.top);
      else if (dock === "left") left = Math.max(left, r.right - host.left);
      else right = Math.max(right, host.right - r.left);
    }
    return { top, bottom, left, right };
  }

  /** Adds a panel (e.g. the seed tray) to the HUD grid. */
  mount(panel: HTMLElement): void {
    this.root.insertBefore(panel, this.readout);
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    window.clearTimeout(this.toastTimer);
    this.root.remove();
  }

  private renderSound(): void {
    const button = this.soundButton;
    const sound = this.options.sound;
    if (!button || !sound) return;
    const muted = sound.muted();
    button.innerHTML = muted ? SOUND_OFF : SOUND_ON;
    button.setAttribute("aria-pressed", String(!muted));
    button.setAttribute("aria-label", muted ? "Sound off (M)" : "Sound on (M)");
    button.title = muted ? "Sound off · M to toggle" : "Sound on · M to toggle";
    button.dataset.muted = String(muted);
  }

  private name(speciesId: string): string {
    return this.options.speciesName?.(speciesId) ?? speciesId;
  }

  private show(message: string, tone: "good" | "warn" | "tip", ms = 1900): void {
    this.toast.textContent = message;
    this.toast.dataset.tone = tone;
    this.toast.style.setProperty("--toast-ms", `${ms}ms`);
    this.toast.classList.remove("toast-show");
    void this.toast.offsetWidth; // restart the entrance animation
    this.toast.classList.add("toast-show");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove("toast-show"), ms);
  }

  private render(): void {
    const where = (t: TileRecord) => `Row ${t.row + 1} · Column ${t.col + 1}`;
    if (this.armed) {
      const name = this.name(this.armed);
      const tile = this.hovered;
      this.hint.textContent = "Tap an empty tile to plant · Tap the card again or press Esc to cancel";
      if (!tile) {
        this.readout.dataset.mode = "planting";
        this.readoutLabel.textContent = "Planting";
        this.readoutValue.textContent = `${name} · pick an empty tile`;
        return;
      }
      const ok = this.options.canPlant?.(this.armed, tile) ?? true;
      this.readout.dataset.mode = ok ? "planting" : "blocked";
      this.readoutLabel.textContent = ok ? "Plant here" : "Taken";
      this.readoutValue.textContent = where(tile);
      return;
    }
    this.hint.textContent = "Tap glowing buds for Bloom Energy · Pick a seed card (or press 1), then tap a tile · Esc cancels";
    // Hover wins while pointing, so the player can compare with the selection.
    const tile = this.hovered ?? this.selected;
    const mode = this.hovered ? "hover" : this.selected ? "selected" : "idle";
    this.readout.dataset.mode = mode;
    if (!tile) {
      this.readoutLabel.textContent = "Garden";
      this.readoutValue.textContent = "Pick a seed, then a tile";
      return;
    }
    const occupant = this.options.describeTile?.(tile);
    this.readoutLabel.textContent = mode === "hover" ? "Tile" : "Selected";
    this.readoutValue.textContent = occupant ? `${where(tile)} · ${occupant}` : where(tile);
  }
}
