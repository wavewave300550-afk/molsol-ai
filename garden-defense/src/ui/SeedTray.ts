import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { PlantSpecies } from "../plants/types.ts";

/**
 * The row of seed cards along the top of the screen. Each card shows a
 * rendered portrait of its plant; tapping a card picks the seed up (and
 * tapping it again puts it back). The tray only talks through callbacks and
 * events, so a future cost/cooldown system can decorate the cards.
 */
export class SeedTray {
  readonly root: HTMLElement;
  private readonly cards = new Map<string, HTMLButtonElement>();
  private readonly off: () => void;

  constructor(species: readonly PlantSpecies[], onToggle: (speciesId: string) => void, events: EventBus<GameEvents>) {
    this.root = document.createElement("div");
    this.root.className = "seed-tray";
    this.root.setAttribute("role", "toolbar");
    this.root.setAttribute("aria-label", "Seeds");
    species.forEach((s, i) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "seed-card";
      card.id = `seed-${s.id}`;
      card.dataset.species = s.id;
      card.setAttribute("aria-pressed", "false");
      card.title = `${s.name}: ${s.blurb} Pick it up, then tap an empty tile.`;
      card.innerHTML = `
        <span class="seed-card-art" aria-hidden="true"><span class="seed-card-loading"></span></span>
        <span class="seed-card-name">${s.name}</span>
        <span class="seed-card-key" aria-hidden="true">${i + 1}</span>`;
      card.addEventListener("click", () => onToggle(s.id));
      this.cards.set(s.id, card);
      this.root.appendChild(card);
    });
    this.off = events.on("seed:armed", ({ speciesId }) => {
      for (const [id, card] of this.cards) card.setAttribute("aria-pressed", String(id === speciesId));
    });
  }

  /** Puts the rendered portrait on a card. */
  setPortrait(speciesId: string, url: string): void {
    const art = this.cards.get(speciesId)?.querySelector(".seed-card-art");
    if (!art) return;
    const img = document.createElement("img");
    img.alt = "";
    img.src = url;
    img.decoding = "async";
    art.replaceChildren(img);
  }

  /** A quick celebratory bounce after planting. */
  celebrate(speciesId: string): void {
    const card = this.cards.get(speciesId);
    if (!card) return;
    card.classList.remove("seed-card-planted");
    void card.offsetWidth; // restart the animation
    card.classList.add("seed-card-planted");
  }

  dispose(): void {
    this.off();
    this.root.remove();
  }
}
