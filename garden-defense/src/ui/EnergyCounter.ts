import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { bloomIcon } from "./bloomIcon.ts";

/**
 * The Bloom Energy counter at the head of the seed tray: a glowing bud icon
 * over a chunky number. The number rolls to its new value instead of
 * jumping; gains make the bud pop and glow, spending gives a little dip, and
 * trying to buy something too expensive shakes it. A collected bud flying
 * in makes the icon brighten in anticipation. Screen readers get the
 * settled balance only (not every rolling digit).
 */
export class EnergyCounter implements System {
  readonly root: HTMLElement;
  private readonly icon: HTMLElement;
  private readonly valueEl: HTMLElement;
  private readonly delta: HTMLElement;
  private readonly announcer: HTMLElement;
  private shown: number;
  private target: number;
  private rendered = -1;
  private incoming = 0;
  private incomingTimer = 0;
  private readonly timers = new Map<string, number>();
  private readonly off: (() => void)[];

  constructor(events: EventBus<GameEvents>, balance: number) {
    this.shown = this.target = balance;
    this.root = document.createElement("div");
    this.root.className = "energy-counter";
    this.root.title = "Bloom Energy: tap the glowing buds on the lawn to collect more";
    this.root.innerHTML = `
      <span class="energy-icon">${bloomIcon("full")}</span>
      <span class="energy-value" aria-hidden="true"></span>
      <span class="energy-delta" aria-hidden="true"></span>
      <span class="visually-hidden" role="status" aria-live="polite"></span>`;
    this.icon = this.root.querySelector(".energy-icon")!;
    this.valueEl = this.root.querySelector(".energy-value")!;
    this.delta = this.root.querySelector(".energy-delta")!;
    this.announcer = this.root.querySelector("[role=status]")!;
    this.announcer.textContent = `Bloom Energy ${balance}`;
    this.render();
    this.off = [
      events.on("energy:changed", ({ balance: now, delta, reason }) => {
        if (reason === "reset") {
          this.snap(now);
          return;
        }
        this.target = now;
        this.announcer.textContent = `Bloom Energy ${now}`;
        this.showDelta(delta);
        this.flash(delta > 0 ? "energy-gain" : "energy-spend", delta > 0 ? 650 : 450);
        if (delta > 0) this.incoming = Math.max(0, this.incoming - 1);
        this.syncIncoming();
      }),
      events.on("bloom:collected", () => {
        this.incoming++;
        this.incomingTimer = 1.5; // safety: never glow forever
        this.syncIncoming();
      }),
      events.on("seed:refused", ({ reason }) => {
        if (reason === "energy") this.flash("energy-denied", 480);
      }),
    ];
  }

  /** Shows `balance` at once: no rolling, no pop, nothing incoming (a fresh level). */
  snap(balance: number): void {
    this.shown = this.target = balance;
    this.incoming = 0;
    this.incomingTimer = 0;
    this.syncIncoming();
    this.announcer.textContent = `Bloom Energy ${balance}`;
    for (const t of this.timers.values()) window.clearTimeout(t);
    this.timers.clear();
    this.root.classList.remove("energy-gain", "energy-spend", "energy-denied");
    this.delta.classList.remove("energy-delta-show");
    this.render();
  }

  /** The number currently on screen (rolls towards the balance). */
  get displayed(): number {
    return Math.round(this.shown);
  }

  /** Where collected buds fly to: the icon's box in client pixels. */
  iconRect(): DOMRect | null {
    const r = this.icon.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  }

  update(dt: number): void {
    if (this.shown !== this.target) {
      // Roll quickly but visibly; always finish within a few frames of the end.
      const next = this.target + (this.shown - this.target) * Math.exp(-11 * dt);
      const step = Math.sign(this.target - this.shown) * Math.max(Math.abs(next - this.shown), 40 * dt);
      this.shown = Math.abs(this.target - this.shown) <= Math.abs(step) ? this.target : this.shown + step;
      this.render();
    }
    if (this.incomingTimer > 0) {
      this.incomingTimer -= dt;
      if (this.incomingTimer <= 0) {
        this.incoming = 0;
        this.syncIncoming();
      }
    }
  }

  dispose(): void {
    this.off.forEach((f) => f());
    for (const t of this.timers.values()) window.clearTimeout(t);
    this.root.remove();
  }

  private render(): void {
    const value = Math.round(this.shown);
    if (value === this.rendered) return;
    this.rendered = value;
    this.valueEl.textContent = String(value);
  }

  private syncIncoming(): void {
    this.root.classList.toggle("energy-incoming", this.incoming > 0);
  }

  private showDelta(delta: number): void {
    this.delta.textContent = delta > 0 ? `+${delta}` : `−${-delta}`;
    this.delta.dataset.tone = delta > 0 ? "gain" : "spend";
    this.restart(this.delta, "energy-delta-show", 950);
  }

  private flash(className: string, ms: number): void {
    this.restart(this.root, className, ms);
  }

  /** Restarts a one-shot CSS animation class. */
  private restart(el: HTMLElement, className: string, ms: number): void {
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
    const key = className;
    window.clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      window.setTimeout(() => el.classList.remove(className), ms),
    );
  }
}
