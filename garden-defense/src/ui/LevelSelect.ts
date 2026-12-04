import type { ProgressStore } from "../levels/ProgressStore.ts";
import { type LevelDefinition, levelEnemyCount } from "../levels/types.ts";
import { flowerIcon, GEAR_ICON, LOCK_ICON, PLAY_ICON, SPROUT_ICON } from "./icons.ts";
import { levelArt } from "./levelArt.ts";
import { ModalScreen } from "./ModalScreen.ts";
import type { AudioSettings } from "./AudioSettings.ts";

export interface LevelSelectOptions {
  levels: readonly LevelDefinition[];
  progress: ProgressStore;
  onPlay: (levelId: string) => void;
  sound?: AudioSettings;
  /** UI click sound. */
  tap?: () => void;
  /** A refused tap (a locked level). */
  deny?: () => void;
  /** Opens the settings (sound volumes). */
  onSettings?: () => void;
  /** A plant's name and portrait (for the plant each level awards). */
  plantInfo?: (speciesId: string) => { name: string; portrait: string | null } | null;
}

type CardState = "locked" | "open" | "done";

/**
 * The level select screen: the game's title over the garden, a row of
 * painted level cards (time of day, the number of Wanderers coming), each
 * showing its best result in Bloom flowers, or a padlock until the level
 * before it is won. The next level to play is highlighted and focused.
 * Levels that award a new plant show it on their card (earned once won).
 * Also: total flowers, a two-tap "reset progress", the sound settings and
 * the sound switch.
 */
export class LevelSelect extends ModalScreen {
  private readonly o: LevelSelectOptions;
  private readonly cards: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly total: HTMLElement;
  private readonly resetButton: HTMLButtonElement;
  private resetArmed = 0;
  private recommended: LevelDefinition | null = null;

  constructor(parent: HTMLElement, options: LevelSelectOptions) {
    super(parent, "level-select", "Choose a level");
    this.o = options;
    this.sheet.classList.add("ls-sheet");
    this.sheet.innerHTML = `
      <header class="ls-header">
        <div class="ls-logo"><span class="ls-logo-icon">${SPROUT_ICON}</span><h1 class="ls-title">Sprout Siege</h1></div>
        <p class="ls-sub">Grow Lantern Blooms for energy, plant Seed Blasters, keep the zombies out of the house!</p>
      </header>
      <ol class="ls-cards" aria-label="Levels"></ol>
      <p class="ls-detail" aria-live="polite"></p>
      <footer class="ls-footer">
        <span class="ls-total"></span>
        <span class="ls-footer-actions"><button type="button" class="ls-reset">Reset progress</button></span>
      </footer>`;
    this.cards = this.sheet.querySelector(".ls-cards")!;
    this.detail = this.sheet.querySelector(".ls-detail")!;
    this.total = this.sheet.querySelector(".ls-total")!;
    this.resetButton = this.sheet.querySelector(".ls-reset")!;
    const footer = this.sheet.querySelector(".ls-footer-actions")!;
    if (options.onSettings) {
      const settings = document.createElement("button");
      settings.type = "button";
      settings.className = "ls-settings";
      settings.innerHTML = `${GEAR_ICON}<span>Sound</span>`;
      settings.setAttribute("aria-label", "Sound settings");
      settings.addEventListener("click", () => {
        options.tap?.();
        options.onSettings?.();
      });
      footer.appendChild(settings);
    }
    if (options.sound) footer.appendChild(options.sound.button("sound-toggle ls-sound"));
    this.resetButton.addEventListener("click", () => this.onReset());
    // Arrow keys move along the row of cards.
    this.cards.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const buttons = Array.from(this.cards.querySelectorAll<HTMLButtonElement>(".level-card"));
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0) return;
      e.preventDefault();
      buttons[Math.max(0, Math.min(buttons.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)))]?.focus();
    });
  }

  /** Rebuilds the cards from the saved progress and shows the screen. */
  open(): void {
    this.disarmReset();
    const focus = this.render();
    this.show(focus);
  }

  private render(): HTMLElement | null {
    const { levels, progress } = this.o;
    this.cards.textContent = "";
    // The level to play next: the first open one not yet won (else the last open one).
    this.recommended = levels.find((l) => progress.isUnlocked(l.id) && !progress.record(l.id).completed) ?? null;
    if (!this.recommended) this.recommended = [...levels].reverse().find((l) => progress.isUnlocked(l.id)) ?? levels[0] ?? null;
    let focus: HTMLElement | null = null;
    levels.forEach((level, i) => {
      const record = progress.record(level.id);
      const state: CardState = !progress.isUnlocked(level.id) ? "locked" : record.completed ? "done" : "open";
      const li = document.createElement("li");
      li.className = "ls-card-slot";
      li.style.setProperty("--i", String(i));
      const card = document.createElement("button");
      card.type = "button";
      card.className = "level-card";
      card.dataset.state = state;
      if (level === this.recommended) card.dataset.next = "true";
      const bigWaves = level.waves.filter((w) => w.big).length;
      const flowers = [0, 1, 2].map((n) => flowerIcon(n >= record.stars)).join("");
      const isNew = state === "open" && record.plays === 0 && i > 0;
      const reward = level.reward ? this.o.plantInfo?.(level.reward) : null;
      const rewardHtml = reward
        ? `<span class="lc-reward" data-reward="${level.reward}" data-earned="${record.completed}" title="${record.completed ? "Earned" : "Win to earn"}: ${reward.name}">
            <span class="lc-reward-art">${reward.portrait ? `<img src="${reward.portrait}" alt="" decoding="async">` : ""}</span>
            <span class="lc-reward-label">${record.completed ? "Earned" : "Win"}</span>
          </span>`
        : "";
      card.innerHTML = `
        <span class="lc-art">${levelArt(level)}</span>
        <span class="lc-number">${level.number}</span>
        ${isNew ? `<span class="lc-new">New!</span>` : ""}
        ${rewardHtml}
        <span class="lc-body">
          <span class="lc-name"></span>
          <span class="lc-meta">${level.waves.length} waves · ${levelEnemyCount(level)} zombies</span>
          <span class="lc-flowers" aria-hidden="true">${flowers}</span>
        </span>
        ${state === "locked" ? `<span class="lc-lock">${LOCK_ICON}<span>Win level ${level.number - 1}</span></span>` : ""}
        ${state !== "locked" ? `<span class="lc-play" aria-hidden="true">${PLAY_ICON}</span>` : ""}`;
      card.querySelector(".lc-name")!.textContent = level.name;
      const status =
        state === "locked"
          ? `locked, win level ${level.number - 1} to open it`
          : state === "done"
            ? `won, best ${record.stars} of 3 flowers`
            : "not won yet";
      const prize = reward ? (record.completed ? ` Earned the ${reward.name}.` : ` Win it to earn the ${reward.name}.`) : "";
      card.setAttribute("aria-label", `Level ${level.number}: ${level.name}. ${level.waves.length} waves, ${bigWaves} big. ${status}.${prize}`);
      if (state === "locked") card.setAttribute("aria-disabled", "true");
      card.addEventListener("click", () => this.choose(level, card, state));
      card.addEventListener("pointerenter", () => this.describe(level));
      card.addEventListener("focus", () => this.describe(level));
      card.addEventListener("pointerleave", () => this.describe(this.recommended));
      li.appendChild(card);
      this.cards.appendChild(li);
      if (level === this.recommended) focus = card;
    });
    this.describe(this.recommended);
    const earned = progress.totalStars;
    this.total.innerHTML = `${flowerIcon(earned === 0)}<span><b>${earned}</b> / ${levels.length * 3} flowers</span>`;
    this.total.setAttribute("aria-label", `${earned} of ${levels.length * 3} flowers earned`);
    this.resetButton.hidden = progress.completedCount === 0 && earned === 0;
    return focus;
  }

  private describe(level: LevelDefinition | null): void {
    if (!level) {
      this.detail.textContent = "";
      return;
    }
    const locked = !this.o.progress.isUnlocked(level.id);
    const reward = level.reward ? this.o.plantInfo?.(level.reward) : null;
    const prize = reward && !this.o.progress.record(level.id).completed ? ` Win to earn the ${reward.name}!` : "";
    this.detail.textContent = locked
      ? `Level ${level.number} · ${level.name}: win level ${level.number - 1} to open this garden.`
      : `Level ${level.number} · ${level.name}: ${level.tagline}${prize}`;
  }

  /** Fills in plant portraits that were not ready when the cards were drawn. */
  refreshArt(): void {
    for (const slot of this.cards.querySelectorAll<HTMLElement>(".lc-reward[data-reward]")) {
      const art = slot.querySelector(".lc-reward-art");
      const info = this.o.plantInfo?.(slot.dataset.reward!);
      if (!art || !info?.portrait || art.querySelector("img")) continue;
      const img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.src = info.portrait;
      art.appendChild(img);
    }
  }

  private choose(level: LevelDefinition, card: HTMLElement, state: CardState): void {
    if (state === "locked") {
      this.o.deny?.();
      this.describe(level);
      card.classList.remove("lc-denied");
      void card.offsetWidth;
      card.classList.add("lc-denied");
      return;
    }
    this.o.tap?.();
    this.o.onPlay(level.id);
  }

  /** Reset needs two taps: the first arms it for a few seconds. */
  private onReset(): void {
    if (this.resetArmed) {
      this.disarmReset();
      this.o.progress.reset();
      this.o.tap?.();
      const focus = this.render();
      focus?.focus({ preventScroll: true });
      return;
    }
    this.o.deny?.();
    this.resetButton.dataset.armed = "true";
    this.resetButton.textContent = "Tap again to erase";
    this.resetArmed = window.setTimeout(() => this.disarmReset(), 3500);
  }

  private disarmReset(): void {
    window.clearTimeout(this.resetArmed);
    this.resetArmed = 0;
    delete this.resetButton.dataset.armed;
    this.resetButton.textContent = "Reset progress";
  }
}
