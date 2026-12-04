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

/** Level cards per page. */
export const LEVELS_PER_PAGE = 5;
/** A horizontal drag at least this long (px) turns the page. */
const SWIPE = 46;

/**
 * The level select screen: the game's title over the garden, and the
 * campaign's painted level cards, five to a page (arrows, swiping, the page
 * dots or the arrow keys turn the pages). Each card shows its time of day,
 * who is coming, its twist (if any) and its best result in Bloom flowers,
 * or a padlock until the level before it is won. The screen opens on the
 * page with the next level to play, highlighted and focused. Levels that
 * award a new plant show it on their card (earned once won). Also: total
 * flowers, a two-tap "reset progress", the sound settings and the sound
 * switch.
 */
export class LevelSelect extends ModalScreen {
  private readonly o: LevelSelectOptions;
  private readonly cards: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly total: HTMLElement;
  private readonly resetButton: HTMLButtonElement;
  private resetArmed = 0;
  private recommended: LevelDefinition | null = null;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly dots: HTMLElement;
  private page = 0;
  /** A swipe just turned the page: swallow the click that ends it. */
  private swipedAt = -1e9;

  constructor(parent: HTMLElement, options: LevelSelectOptions) {
    super(parent, "level-select", "Choose a level");
    this.o = options;
    this.sheet.classList.add("ls-sheet");
    this.sheet.innerHTML = `
      <header class="ls-header">
        <div class="ls-logo"><span class="ls-logo-icon">${SPROUT_ICON}</span><h1 class="ls-title">Sprout Siege</h1></div>
        <p class="ls-sub">Grow Lantern Blooms for energy, plant Seed Blasters, keep the zombies out of the house!</p>
      </header>
      <div class="ls-pager">
        <button type="button" class="ls-page-btn" data-dir="-1" aria-label="Previous levels"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <ol class="ls-cards" aria-label="Levels"></ol>
        <button type="button" class="ls-page-btn" data-dir="1" aria-label="More levels"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <div class="ls-dots" role="group" aria-label="Level pages"></div>
      <p class="ls-detail" aria-live="polite"></p>
      <footer class="ls-footer">
        <span class="ls-total"></span>
        <span class="ls-footer-actions"><button type="button" class="ls-reset">Reset progress</button></span>
      </footer>`;
    this.cards = this.sheet.querySelector(".ls-cards")!;
    this.detail = this.sheet.querySelector(".ls-detail")!;
    this.total = this.sheet.querySelector(".ls-total")!;
    this.resetButton = this.sheet.querySelector(".ls-reset")!;
    [this.prev, this.next] = Array.from(this.sheet.querySelectorAll<HTMLButtonElement>(".ls-page-btn")) as [HTMLButtonElement, HTMLButtonElement];
    this.dots = this.sheet.querySelector(".ls-dots")!;
    for (const button of [this.prev, this.next]) {
      button.addEventListener("click", () => this.turn(Number(button.dataset.dir)));
    }
    // Swiping the cards turns the page.
    let swipe: { x: number; y: number; id: number } | null = null;
    this.cards.addEventListener("pointerdown", (e) => {
      swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    const endSwipe = (e: PointerEvent) => {
      if (!swipe || swipe.id !== e.pointerId) return;
      const dx = e.clientX - swipe.x;
      const dy = e.clientY - swipe.y;
      swipe = null;
      if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy) * 1.4 && this.turn(dx < 0 ? 1 : -1)) this.swipedAt = performance.now();
    };
    this.cards.addEventListener("pointerup", endSwipe);
    this.cards.addEventListener("pointercancel", () => (swipe = null));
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
    // Arrow keys move along the row of cards, and on to the next or previous page at its ends.
    this.cards.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const buttons = Array.from(this.cards.querySelectorAll<HTMLButtonElement>(".level-card"));
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0) return;
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      const to = i + step;
      if (to >= 0 && to < buttons.length) buttons[to]!.focus();
      else if (this.turn(step, false)) {
        const fresh = this.cards.querySelectorAll<HTMLButtonElement>(".level-card");
        fresh[step > 0 ? 0 : fresh.length - 1]?.focus({ preventScroll: true });
      }
    });
  }

  get pages(): number {
    return Math.max(1, Math.ceil(this.o.levels.length / LEVELS_PER_PAGE));
  }

  /** The page shown (0-based). */
  get currentPage(): number {
    return this.page;
  }

  /** Turns `step` pages (±1). Returns false at either end. */
  turn(step: number, focus = true): boolean {
    return this.showPage(this.page + step, focus);
  }

  /** Shows page `page` (0-based). Returns false if it doesn't exist or is already shown. */
  showPage(page: number, focus = true): boolean {
    if (page < 0 || page >= this.pages || page === this.page) return false;
    this.o.tap?.();
    this.cards.dataset.dir = page > this.page ? "next" : "prev";
    this.page = page;
    const card = this.render();
    if (focus) (card ?? this.cards.querySelector<HTMLElement>(".level-card"))?.focus({ preventScroll: true });
    return true;
  }

  /** Rebuilds the cards from the saved progress and shows the screen. */
  open(): void {
    this.disarmReset();
    // Open on the page with the level to play next.
    this.recommended = this.pickRecommended();
    const at = this.recommended ? this.o.levels.indexOf(this.recommended) : 0;
    this.page = Math.max(0, Math.floor(at / LEVELS_PER_PAGE));
    delete this.cards.dataset.dir;
    const focus = this.render();
    this.show(focus ?? this.cards.querySelector<HTMLElement>(".level-card"));
  }

  /** The level to play next: the first open one not yet won (else the last open one). */
  private pickRecommended(): LevelDefinition | null {
    const { levels, progress } = this.o;
    return (
      levels.find((l) => progress.isUnlocked(l.id) && !progress.record(l.id).completed) ??
      [...levels].reverse().find((l) => progress.isUnlocked(l.id)) ??
      levels[0] ??
      null
    );
  }

  private render(): HTMLElement | null {
    const { levels, progress } = this.o;
    this.cards.textContent = "";
    this.recommended = this.pickRecommended();
    let focus: HTMLElement | null = null;
    const first = this.page * LEVELS_PER_PAGE;
    levels.slice(first, first + LEVELS_PER_PAGE).forEach((level, slot) => {
      const i = first + slot;
      const record = progress.record(level.id);
      const state: CardState = !progress.isUnlocked(level.id) ? "locked" : record.completed ? "done" : "open";
      const li = document.createElement("li");
      li.className = "ls-card-slot";
      li.style.setProperty("--i", String(slot));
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
          ${level.rule ? `<span class="lc-rule"></span>` : ""}
          <span class="lc-meta">${level.waves.length} waves · ${levelEnemyCount(level)} zombies</span>
          <span class="lc-flowers" aria-hidden="true">${flowers}</span>
        </span>
        ${state === "locked" ? `<span class="lc-lock">${LOCK_ICON}<span>Win level ${level.number - 1}</span></span>` : ""}
        ${state !== "locked" ? `<span class="lc-play" aria-hidden="true">${PLAY_ICON}</span>` : ""}`;
      card.querySelector(".lc-name")!.textContent = level.name;
      const rule = card.querySelector(".lc-rule");
      if (rule) rule.textContent = level.rule!;
      const status =
        state === "locked"
          ? `locked, win level ${level.number - 1} to open it`
          : state === "done"
            ? `won, best ${record.stars} of 3 flowers`
            : "not won yet";
      const prize = reward ? (record.completed ? ` Earned the ${reward.name}.` : ` Win it to earn the ${reward.name}.`) : "";
      const twist = level.rule ? ` ${level.rule}.` : "";
      card.setAttribute("aria-label", `Level ${level.number}: ${level.name}.${twist} ${level.waves.length} waves, ${bigWaves} big. ${status}.${prize}`);
      if (state === "locked") card.setAttribute("aria-disabled", "true");
      card.addEventListener("click", () => this.choose(level, card, state));
      card.addEventListener("pointerenter", () => this.describe(level));
      card.addEventListener("focus", () => this.describe(level));
      card.addEventListener("pointerleave", () => this.describe(this.recommended && this.onPage(this.recommended) ? this.recommended : level));
      li.appendChild(card);
      this.cards.appendChild(li);
      if (level === this.recommended) focus = card;
    });
    this.renderPager();
    this.describe(this.recommended && this.onPage(this.recommended) ? this.recommended : (levels[first] ?? null));
    const earned = progress.totalStars;
    this.total.innerHTML = `${flowerIcon(earned === 0)}<span><b>${earned}</b> / ${levels.length * 3} flowers</span>`;
    this.total.setAttribute("aria-label", `${earned} of ${levels.length * 3} flowers earned`);
    this.resetButton.hidden = progress.completedCount === 0 && earned === 0;
    return focus;
  }

  private onPage(level: LevelDefinition): boolean {
    return Math.floor(this.o.levels.indexOf(level) / LEVELS_PER_PAGE) === this.page;
  }

  /** The arrows (hidden at the ends) and a dot per page; the page holding the next level gets a sparkle. */
  private renderPager(): void {
    const pages = this.pages;
    this.prev.hidden = this.page === 0;
    this.next.hidden = this.page >= pages - 1;
    this.sheet.querySelector(".ls-pager")!.classList.toggle("ls-single", pages <= 1);
    this.dots.hidden = pages <= 1;
    this.dots.textContent = "";
    const nextPage = this.recommended ? Math.floor(this.o.levels.indexOf(this.recommended) / LEVELS_PER_PAGE) : -1;
    for (let p = 0; p < pages; p++) {
      const from = p * LEVELS_PER_PAGE + 1;
      const to = Math.min(this.o.levels.length, from + LEVELS_PER_PAGE - 1);
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "ls-dot";
      dot.textContent = `${from}–${to}`;
      dot.setAttribute("aria-label", `Levels ${from} to ${to}`);
      if (p === this.page) dot.setAttribute("aria-current", "true");
      if (p === nextPage && p !== this.page) dot.dataset.next = "true";
      const locked = !this.o.progress.isUnlocked(this.o.levels[from - 1]!.id);
      if (locked) dot.dataset.locked = "true";
      dot.addEventListener("click", () => this.showPage(p));
      this.dots.appendChild(dot);
    }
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
    // The tail end of a swipe is not a tap.
    if (performance.now() - this.swipedAt < 400) return;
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
      this.page = 0;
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
