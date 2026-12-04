import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents, SessionState } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { DirectorState } from "../levels/WaveDirector.ts";
import { FLAG_ICON, PAUSE_ICON, WANDERER_HEAD } from "./icons.ts";

/** What the meter reads every frame (the wave director and the game flow). */
export interface WaveMeterSource {
  readonly director: {
    readonly state: DirectorState;
    readonly progress: number;
    readonly flags: number[];
    readonly wave: number;
    readonly waves: number;
    readonly prepLeft: number;
    readonly bigWave: boolean;
    readonly finalWave: boolean;
  };
  readonly session: { readonly state: SessionState };
}

type Phase = "prep" | "waves" | "big" | "final" | "last" | "cleared" | "overrun";

/**
 * The compact wave progress indicator (top right, next to the pause button):
 * the level number, a short status (get ready / wave 2 of 5 / big wave /
 * final wave / last ones), and a garden path that fills as the level's
 * zombies arrive, with the Wanderer's head riding the front and a pennant
 * where each big wave begins (raised once that wave is under way).
 */
export class WaveMeter implements System {
  readonly root: HTMLElement;
  private readonly o: WaveMeterSource;
  private readonly meter: HTMLElement;
  private readonly levelLabel: HTMLElement;
  private readonly status: HTMLElement;
  private readonly track: HTMLElement;
  private readonly flagsEl: HTMLElement;
  private flagEls: { el: HTMLElement; at: number; reached: boolean }[] = [];
  private shown = 0;
  private shownText = "";
  private percent = -1;
  private phase: Phase | null = null;
  private statusText = "";
  private readonly off: (() => void)[] = [];

  constructor(source: WaveMeterSource, events: EventBus<GameEvents>, onPause: () => void) {
    this.o = source;
    this.root = document.createElement("div");
    this.root.className = "wave-hud";
    this.root.innerHTML = `
      <div class="wave-meter">
        <div class="wave-meter-top">
          <span class="wave-level"></span>
          <span class="wave-status" aria-live="polite"></span>
        </div>
        <div class="wave-track" role="progressbar" aria-label="Zombies arrived" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <span class="wave-fill"></span>
          <span class="wave-flags"></span>
          <span class="wave-head">${WANDERER_HEAD}</span>
        </div>
      </div>
      <button type="button" class="pause-button" aria-label="Pause (P)" title="Pause · P or Esc">${PAUSE_ICON}</button>`;
    this.meter = this.root.querySelector(".wave-meter")!;
    this.levelLabel = this.root.querySelector(".wave-level")!;
    this.status = this.root.querySelector(".wave-status")!;
    this.track = this.root.querySelector(".wave-track")!;
    this.flagsEl = this.root.querySelector(".wave-flags")!;
    this.root.querySelector(".pause-button")!.addEventListener("click", (e) => {
      e.stopPropagation();
      onPause();
    });
    this.off.push(events.on("level:started", ({ number }) => this.begin(number)));
  }

  update(dt: number): void {
    const { director, session } = this.o;
    if (session.state === "menu") return;
    // Ease towards the real progress so the head glides rather than jumps.
    const target = director.progress;
    this.shown += (target - this.shown) * Math.min(1, dt * 4);
    if (Math.abs(target - this.shown) < 0.0005) this.shown = target;
    // Only touch the DOM when what it shows changes.
    const p = this.shown.toFixed(4);
    if (p !== this.shownText) {
      this.shownText = p;
      this.meter.style.setProperty("--p", p);
    }
    const percent = Math.round(target * 100);
    if (percent !== this.percent) {
      this.percent = percent;
      this.track.setAttribute("aria-valuenow", String(percent));
    }
    for (const flag of this.flagEls) {
      const reached = director.state !== "prep" && this.shown >= flag.at - 0.002 && target > 0;
      if (reached !== flag.reached) {
        flag.reached = reached;
        flag.el.classList.toggle("reached", reached);
      }
    }

    let phase: Phase;
    let text: string;
    if (session.state === "won") {
      phase = "cleared";
      text = "Cleared!";
    } else if (session.state === "lost") {
      phase = "overrun";
      text = "Overrun!";
    } else if (director.state === "prep" || director.state === "idle") {
      phase = "prep";
      text = `Get ready · ${Math.ceil(director.prepLeft)}s`;
    } else if (director.state === "done") {
      phase = "last";
      text = "Last ones!";
    } else if (director.bigWave) {
      phase = director.finalWave ? "final" : "big";
      text = director.finalWave ? "Final wave!" : "Big wave!";
    } else {
      phase = "waves";
      // Between waves, name the one coming next.
      const wave = director.state === "calm" ? director.wave + 1 : director.wave;
      text = `Wave ${Math.min(director.waves, Math.max(1, wave))} of ${director.waves}`;
    }
    if (phase !== this.phase) {
      this.phase = phase;
      this.meter.dataset.phase = phase;
    }
    if (text !== this.statusText) {
      this.statusText = text;
      this.status.textContent = text;
    }
  }

  dispose(): void {
    this.off.forEach((f) => f());
    this.root.remove();
  }

  /** A fresh level: label, empty path, its big-wave pennants. */
  private begin(number: number): void {
    this.levelLabel.textContent = `Level ${number}`;
    this.shown = 0;
    this.phase = null;
    this.statusText = "";
    this.shownText = "0";
    this.percent = -1;
    this.meter.style.setProperty("--p", "0");
    this.flagsEl.textContent = "";
    this.flagEls = this.o.director.flags.map((at) => {
      const el = document.createElement("span");
      el.className = "wave-flag";
      el.style.setProperty("--at", at.toFixed(4));
      el.innerHTML = FLAG_ICON;
      this.flagsEl.appendChild(el);
      return { el, at, reached: false };
    });
  }
}
