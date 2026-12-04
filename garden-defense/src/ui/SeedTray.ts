import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { SeedStatus } from "../economy/SeedShop.ts";
import type { PlantSpecies } from "../plants/types.ts";
import { bloomIcon } from "./bloomIcon.ts";
import { SHOVEL_ART } from "./icons.ts";

type CardState = "ready" | "cooldown" | "expensive";

interface Card {
  readonly el: HTMLButtonElement;
  readonly species: PlantSpecies;
  index: number;
  state: CardState | null;
  recharge: number;
}

export interface SeedTrayOptions {
  /** Adds the shovel button at the end of the tray. */
  onShovel?: () => void;
}

/**
 * The row of seed cards along the top of the screen. Each card shows a
 * rendered portrait of its plant and its price in Bloom Energy; tapping a
 * card picks the seed up (and tapping it again puts it back).
 *
 * Cards mirror the shop: a card the player can't afford is dimmed with its
 * price in red, and after planting a dusky veil covers the card and drains
 * away as it regrows, finishing with a little shine. Unavailable cards stay
 * tappable so the player gets told why (a shake and a message).
 *
 * Only unlocked plants are shown (`setRoster`); a plant the player has just
 * earned wears a "New!" ribbon until it is first picked up. The shovel sits
 * at the end of the tray.
 */
export class SeedTray {
  readonly root: HTMLElement;
  private readonly cards = new Map<string, Card>();
  private readonly off: (() => void)[];
  private readonly timers = new Map<string, number>();
  private readonly onResize = () => this.fitNames();
  /** The shovel button, if the tray has one. */
  readonly shovel: HTMLButtonElement | null = null;

  constructor(species: readonly PlantSpecies[], onToggle: (speciesId: string) => void, events: EventBus<GameEvents>, options: SeedTrayOptions = {}) {
    this.root = document.createElement("div");
    this.root.className = "seed-tray";
    this.root.setAttribute("role", "toolbar");
    this.root.setAttribute("aria-label", "Seeds");
    species.forEach((s, i) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "seed-card";
      el.id = `seed-${s.id}`;
      el.dataset.species = s.id;
      el.setAttribute("aria-pressed", "false");
      el.title = `${s.name} (${s.seed.cost} Bloom Energy): ${s.blurb} Pick it up, then tap an empty tile.`;
      el.innerHTML = `
        <span class="seed-card-art" aria-hidden="true"><span class="seed-card-loading"></span></span>
        <span class="seed-card-name">${s.name}</span>
        <span class="seed-card-price" aria-hidden="true">${bloomIcon("mini")}<span class="seed-card-cost">${s.seed.cost}</span></span>
        <span class="seed-card-veil" aria-hidden="true"></span>
        <span class="seed-card-new" aria-hidden="true">New!</span>
        <span class="seed-card-key" aria-hidden="true">${i + 1}</span>`;
      el.addEventListener("click", () => onToggle(s.id));
      const card: Card = { el, species: s, index: i, state: null, recharge: 1 };
      this.cards.set(s.id, card);
      this.root.appendChild(el);
      this.apply(card, "ready", 1);
    });
    if (options.onShovel) {
      const shovel = document.createElement("button");
      shovel.type = "button";
      shovel.className = "shovel-card";
      shovel.id = "shovel";
      shovel.setAttribute("aria-pressed", "false");
      shovel.setAttribute("aria-label", "Shovel: dig up a plant. Key Q.");
      shovel.title = "Shovel (Q): pick it up, then tap a plant to dig it up";
      shovel.innerHTML = `
        <span class="shovel-card-art" aria-hidden="true">${SHOVEL_ART}</span>
        <span class="shovel-card-name" aria-hidden="true">Dig</span>
        <span class="seed-card-key" aria-hidden="true">Q</span>`;
      const onShovel = options.onShovel;
      shovel.addEventListener("click", () => onShovel());
      this.root.appendChild(shovel);
      this.shovel = shovel;
    }
    this.off = [
      events.on("seed:armed", ({ speciesId }) => {
        for (const [id, card] of this.cards) card.el.setAttribute("aria-pressed", String(id === speciesId));
      }),
      events.on("seed:refused", ({ speciesId }) => this.deny(speciesId)),
      events.on("shovel:armed", ({ armed }) => this.shovel?.setAttribute("aria-pressed", String(armed))),
    ];
    // Names are measured once the tray is on screen and its font has loaded.
    window.addEventListener("resize", this.onResize);
    requestAnimationFrame(this.onResize);
    void document.fonts?.ready.then(this.onResize);
  }

  /**
   * Shrinks any name too long for its card so it still fits on one line (for
   * example "Lantern Bloom"). Measured rather than guessed, so it holds for
   * any future plant name, font or card size.
   */
  fitNames(): void {
    for (const card of this.cards.values()) {
      const name = card.el.querySelector<HTMLElement>(".seed-card-name");
      if (!name) continue;
      name.style.fontSize = "";
      name.style.letterSpacing = "";
      if (name.offsetParent === null) continue; // hidden (compact phone cards)
      const style = getComputedStyle(name);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const room = name.clientWidth - padding;
      const text = name.scrollWidth - padding;
      if (text <= room + 0.5) continue;
      name.style.letterSpacing = "-0.01em";
      const tight = name.scrollWidth - padding;
      const size = parseFloat(style.fontSize) * Math.min(1, room / tight) * 0.98;
      name.style.fontSize = `${Math.max(8, Math.floor(size * 10) / 10)}px`;
    }
  }

  /**
   * Brings the cards up to date with the shop. Cheap enough to call every
   * frame: the DOM is only touched when something visible changes.
   */
  sync(status: (speciesId: string) => SeedStatus): void {
    for (const card of this.cards.values()) {
      const s = status(card.species.id);
      const state: CardState = s.cooldownLeft > 0 ? "cooldown" : s.affordable ? "ready" : "expensive";
      this.apply(card, state, s.recharge);
    }
  }

  /**
   * Shows only the plants the player has unlocked, numbered in order (number
   * keys follow), with a "New!" ribbon on any in `fresh`.
   */
  setRoster(speciesIds: readonly string[], fresh: ReadonlySet<string> = new Set()): void {
    for (const card of this.cards.values()) {
      const index = speciesIds.indexOf(card.species.id);
      const shown = index >= 0;
      card.el.hidden = !shown;
      card.el.dataset.new = String(shown && fresh.has(card.species.id));
      if (shown && index !== card.index) {
        card.index = index;
        card.el.querySelector(".seed-card-key")!.textContent = String(index + 1);
        const state = card.state;
        card.state = null; // re-label with the new key
        if (state) this.apply(card, state, card.recharge);
      }
    }
    this.root.dataset.count = String(speciesIds.length);
    requestAnimationFrame(this.onResize);
  }

  /** Takes the "New!" ribbon off a card. */
  markSeen(speciesId: string): void {
    const card = this.cards.get(speciesId);
    if (card) card.el.dataset.new = "false";
  }

  /** The plants on show, in order. */
  get roster(): string[] {
    return [...this.cards.values()].filter((c) => !c.el.hidden).sort((a, b) => a.index - b.index).map((c) => c.species.id);
  }

  /** The state a card is showing (for tests and the console). */
  stateOf(speciesId: string): CardState | null {
    return this.cards.get(speciesId)?.state ?? null;
  }

  /** Puts the rendered portrait on a card. */
  setPortrait(speciesId: string, url: string): void {
    const art = this.cards.get(speciesId)?.el.querySelector(".seed-card-art");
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
    if (card) this.restart(card.el, "seed-card-planted", 560);
  }

  /** A "no" shake for a card that can't be used yet. */
  deny(speciesId: string): void {
    const card = this.cards.get(speciesId);
    if (card) this.restart(card.el, "seed-card-denied", 420);
  }

  dispose(): void {
    window.removeEventListener("resize", this.onResize);
    this.off.forEach((f) => f());
    for (const t of this.timers.values()) window.clearTimeout(t);
    this.root.remove();
  }

  private apply(card: Card, state: CardState, recharge: number): void {
    const el = card.el;
    if (state === "cooldown" && Math.abs(recharge - card.recharge) > 0.004) {
      card.recharge = recharge;
      el.style.setProperty("--recharge", recharge.toFixed(3));
    }
    if (state === card.state) return;
    const wasCooling = card.state === "cooldown";
    card.state = state;
    el.dataset.state = state;
    el.setAttribute("aria-disabled", String(state !== "ready"));
    const { name, seed } = card.species;
    const why = state === "cooldown" ? ", regrowing" : state === "expensive" ? ", not enough Bloom Energy" : "";
    el.setAttribute("aria-label", `${name}, ${seed.cost} Bloom Energy${why}. Key ${card.index + 1}.`);
    if (state !== "cooldown") {
      card.recharge = 1;
      el.style.setProperty("--recharge", "1");
    }
    // Finished regrowing: a shine runs across the card.
    if (wasCooling && state !== "cooldown") this.restart(el, "seed-card-regrown", 700);
  }

  private restart(el: HTMLElement, className: string, ms: number): void {
    el.classList.remove(className);
    void el.offsetWidth; // restart the animation
    el.classList.add(className);
    const key = `${el.id}|${className}`;
    window.clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      window.setTimeout(() => el.classList.remove(className), ms),
    );
  }
}
