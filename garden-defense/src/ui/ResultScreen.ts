import type { LevelResult } from "../core/events.ts";
import type { LevelDefinition } from "../levels/types.ts";
import { flowerIcon, LEVELS_ICON, NEXT_ICON, RESTART_ICON, WILTED_SPROUT } from "./icons.ts";
import { formatTime, menuButton, ModalScreen } from "./ModalScreen.ts";

export interface ResultScreenOptions {
  onNext: () => void;
  onReplay: () => void;
  onMenu: () => void;
  tap?: () => void;
  /** Called as each earned flower pops in (0, 1, 2), for its chime. */
  flower?: (index: number) => void;
  /** Skip the confetti and the staggered pops (reduced motion). */
  calm?: () => boolean;
  /** A plant's name, one-line description and portrait (for the "new plant" reward). */
  plantInfo?: (speciesId: string) => { name: string; blurb: string; portrait: string | null } | null;
  /** The fanfare as a new plant is revealed. */
  reward?: () => void;
}

const DEFEAT_TIPS = [
  "Plant Lantern Blooms first: every one pays for itself in under 30 seconds.",
  "Put a Seed Blaster in every row before the first big wave.",
  "Collect buds quickly: uncollected ones fade away.",
  "Two Seed Blasters in one row stop zombies twice as fast.",
  "Blasters near the house get the most shots in before a zombie reaches them.",
  "A Thorn Bastion in front of your Blasters holds zombies up while they shoot.",
  "Dig up a worn-out plant with the shovel and plant a fresh one in its place.",
  "Sticky Dew slows zombies down, so every other plant gets more shots in.",
  "Save a Burst Balsam for the moment a crowd bunches up.",
];

const CONFETTI = ["#ffd84a", "#ff9a3c", "#8fdc60", "#7cc8ff", "#ff8fb3", "#fff3b0"];

/**
 * The end of a level. Victory: "Garden saved!", up to three Bloom flowers
 * popping in one by one, how it went (zombies stopped, plants lost, energy
 * gathered, time), what it unlocked, and confetti; then Next level, Replay or
 * Levels. Defeat: a wilted sprout, a tip for next time, Try again or Levels.
 */
export class ResultScreen extends ModalScreen {
  private readonly o: ResultScreenOptions;
  private readonly confetti: HTMLElement;
  private timers: number[] = [];
  private tipIndex = Math.floor(Math.random() * DEFEAT_TIPS.length);

  constructor(parent: HTMLElement, options: ResultScreenOptions) {
    super(parent, "result-screen", "Level result");
    this.o = options;
    this.confetti = document.createElement("div");
    this.confetti.className = "confetti";
    this.confetti.setAttribute("aria-hidden", "true");
    this.root.insertBefore(this.confetti, this.sheet);
  }

  showWin(level: LevelDefinition, result: LevelResult, next: LevelDefinition | null, campaignDone: boolean): void {
    this.reset("won");
    const unlockedLine = result.unlocked && next ? `<p class="result-unlock"><b>Level ${next.number} · ${escapeHtml(next.name)}</b> is now open!</p>` : "";
    const badges = [result.firstClear ? "First win!" : "", !result.firstClear && result.improved ? "New best!" : ""].filter(Boolean);
    const hint = result.stars < 3 ? `<p class="result-hint">${result.stars === 2 ? "Lose no plants" : "Lose two plants or fewer"} for ${result.stars === 2 ? "all three" : "two"} flowers</p>` : "";
    this.sheet.innerHTML = `
      <p class="sheet-kicker">Level ${level.number} · ${escapeHtml(level.name)}</p>
      <h2 class="sheet-title result-title">${campaignDone && !next ? "Every garden is safe!" : "Garden saved!"}</h2>
      <div class="result-flowers" role="img" aria-label="${result.stars} of 3 flowers">
        ${[0, 1, 2].map((i) => `<span class="result-flower" data-earned="${i < result.stars}" style="--i:${i}">${flowerIcon(true)}${i < result.stars ? flowerIcon(false) : ""}</span>`).join("")}
      </div>
      ${badges.length ? `<p class="result-badges">${badges.map((b) => `<span class="result-badge">${b}</span>`).join("")}</p>` : ""}
      <ul class="result-stats">
        <li><b>${result.defeated}</b><span>zombies stopped</span></li>
        <li><b>${result.plantsLost}</b><span>${result.plantsLost === 1 ? "plant" : "plants"} lost</span></li>
        <li><b>${result.gathered}</b><span>energy gathered</span></li>
        <li><b>${formatTime(result.time)}</b><span>time</span></li>
      </ul>
      ${hint}
      ${this.rewardHtml(result.plant)}
      ${unlockedLine}
      <div class="sheet-actions"></div>`;
    const actions = this.sheet.querySelector(".sheet-actions")!;
    let primary: HTMLButtonElement;
    if (next) {
      primary = menuButton("Next level", NEXT_ICON, "primary");
      primary.addEventListener("click", this.act(this.o.onNext));
      const replay = menuButton("Replay", RESTART_ICON);
      replay.addEventListener("click", this.act(this.o.onReplay));
      const menu = menuButton("Levels", LEVELS_ICON);
      menu.addEventListener("click", this.act(this.o.onMenu));
      actions.append(primary, replay, menu);
    } else {
      primary = menuButton("Levels", LEVELS_ICON, "primary");
      primary.addEventListener("click", this.act(this.o.onMenu));
      const replay = menuButton("Replay", RESTART_ICON);
      replay.addEventListener("click", this.act(this.o.onReplay));
      actions.append(primary, replay);
    }
    const calm = this.o.calm?.() ?? false;
    // Flowers pop in one by one, each with its chime.
    for (let i = 0; i < result.stars; i++) {
      this.timers.push(window.setTimeout(() => this.o.flower?.(i), calm ? 0 : 520 + i * 380));
    }
    // The new plant is revealed after the flowers, with its own fanfare.
    if (result.plant && this.o.plantInfo?.(result.plant)) {
      this.timers.push(window.setTimeout(() => this.o.reward?.(), calm ? 150 : 900 + result.stars * 380));
    }
    if (!calm) this.throwConfetti();
    this.show(primary);
  }

  private rewardHtml(speciesId: string | null): string {
    const info = speciesId ? this.o.plantInfo?.(speciesId) : null;
    if (!info) return "";
    const art = info.portrait ? `<img src="${info.portrait}" alt="" decoding="async">` : "";
    return `
      <div class="result-reward" role="status">
        <span class="result-reward-art" aria-hidden="true">${art}</span>
        <span class="result-reward-text">
          <span class="result-reward-kicker">New plant!</span>
          <b class="result-reward-name">${escapeHtml(info.name)}</b>
          <span class="result-reward-blurb">${escapeHtml(info.blurb)}</span>
        </span>
      </div>`;
  }

  showLoss(level: LevelDefinition, defeated: number): void {
    this.reset("lost");
    const tip = DEFEAT_TIPS[this.tipIndex++ % DEFEAT_TIPS.length]!;
    this.sheet.innerHTML = `
      <div class="result-art">${WILTED_SPROUT}</div>
      <p class="sheet-kicker">Level ${level.number} · ${escapeHtml(level.name)}</p>
      <h2 class="sheet-title result-title">The zombies got in!</h2>
      <p class="sheet-sub">${defeated > 0 ? `You stopped ${defeated} ${defeated === 1 ? "zombie" : "zombies"} before one slipped through.` : "One slipped through to the house."}</p>
      <p class="result-tip"><b>Tip:</b> ${tip}</p>
      <div class="sheet-actions"></div>`;
    const actions = this.sheet.querySelector(".sheet-actions")!;
    const retry = menuButton("Try again", RESTART_ICON, "primary");
    retry.addEventListener("click", this.act(this.o.onReplay));
    const menu = menuButton("Levels", LEVELS_ICON);
    menu.addEventListener("click", this.act(this.o.onMenu));
    actions.append(retry, menu);
    this.show(retry);
  }

  override close(): void {
    this.clearTimers();
    super.close();
  }

  override dispose(): void {
    this.clearTimers();
    super.dispose();
  }

  private act(fn: () => void): () => void {
    return () => {
      this.o.tap?.();
      fn();
    };
  }

  private reset(result: "won" | "lost"): void {
    this.clearTimers();
    this.root.dataset.result = result;
    this.confetti.textContent = "";
  }

  private clearTimers(): void {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers = [];
  }

  private throwConfetti(): void {
    const pieces: string[] = [];
    for (let i = 0; i < 42; i++) {
      const left = Math.random() * 100;
      const delay = Math.random() * 0.9;
      const duration = 2.4 + Math.random() * 1.8;
      const drift = (Math.random() * 2 - 1) * 70;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540);
      const color = CONFETTI[i % CONFETTI.length]!;
      const shape = i % 3 === 0 ? "round" : "strip";
      pieces.push(
        `<i class="confetti-${shape}" style="left:${left.toFixed(1)}%;--delay:${delay.toFixed(2)}s;--dur:${duration.toFixed(2)}s;--drift:${drift.toFixed(0)}px;--spin:${spin.toFixed(0)}deg;--c:${color}"></i>`,
      );
    }
    this.confetti.innerHTML = pieces.join("");
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
