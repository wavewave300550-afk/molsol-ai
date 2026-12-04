export type BannerTone = "intro" | "go" | "warn" | "final" | "win" | "lose";

export interface BannerMessage {
  /** Small line above the title (e.g. "Level 2"). */
  kicker?: string;
  title: string;
  /** Line under the title. */
  sub?: string;
  tone: BannerTone;
  /** How long it stays up, entrance and exit included. */
  ms?: number;
}

/**
 * Big centre-screen announcements (level intro, "Here they come!", big and
 * final wave warnings, the moment a level is won or lost), and a glow along
 * the edge of the screen the danger comes from. Purely visual: never takes
 * a tap, and gone before anything needs the space.
 */
export class Banner {
  readonly root: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly kicker: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly edges: Record<"left" | "right", HTMLElement>;
  private timer = 0;
  private readonly edgeTimers: Record<"left" | "right", number> = { left: 0, right: 0 };
  private readonly host: HTMLElement;

  /** `parent` gets `data-banner` while a banner is up, so other messages can make room for it. */
  constructor(parent: HTMLElement) {
    this.host = parent;
    this.root = document.createElement("div");
    this.root.className = "banner-layer";
    this.root.innerHTML = `
      <div class="edge-glow" data-side="left"></div>
      <div class="edge-glow" data-side="right"></div>
      <div class="banner" role="status" aria-live="assertive">
        <span class="banner-kicker"></span>
        <span class="banner-title"></span>
        <span class="banner-sub"></span>
      </div>`;
    this.banner = this.root.querySelector(".banner")!;
    this.kicker = this.root.querySelector(".banner-kicker")!;
    this.title = this.root.querySelector(".banner-title")!;
    this.sub = this.root.querySelector(".banner-sub")!;
    this.edges = {
      left: this.root.querySelector('.edge-glow[data-side="left"]')!,
      right: this.root.querySelector('.edge-glow[data-side="right"]')!,
    };
    parent.appendChild(this.root);
  }

  show(message: BannerMessage): void {
    const ms = message.ms ?? 2200;
    this.kicker.textContent = message.kicker ?? "";
    this.kicker.hidden = !message.kicker;
    this.title.textContent = message.title;
    this.sub.textContent = message.sub ?? "";
    this.sub.hidden = !message.sub;
    this.banner.dataset.tone = message.tone;
    this.banner.style.setProperty("--banner-ms", `${ms}ms`);
    this.banner.classList.remove("banner-show");
    void this.banner.offsetWidth; // restart the animation
    this.banner.classList.add("banner-show");
    this.host.dataset.banner = message.tone;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.end(), ms);
  }

  /** Pulses a warm glow along one edge of the screen (where the trouble is). */
  edge(side: "left" | "right", tone: "warn" | "alarm", ms: number): void {
    const el = this.edges[side];
    el.dataset.tone = tone;
    el.style.setProperty("--edge-ms", `${ms}ms`);
    el.classList.remove("edge-show");
    void el.offsetWidth;
    el.classList.add("edge-show");
    window.clearTimeout(this.edgeTimers[side]);
    this.edgeTimers[side] = window.setTimeout(() => el.classList.remove("edge-show"), ms);
  }

  /** Clears everything at once (a new level, the menu). */
  hide(): void {
    window.clearTimeout(this.timer);
    this.end();
    for (const side of ["left", "right"] as const) {
      window.clearTimeout(this.edgeTimers[side]);
      this.edges[side].classList.remove("edge-show");
    }
  }

  dispose(): void {
    this.hide();
    this.root.remove();
  }

  private end(): void {
    this.banner.classList.remove("banner-show");
    delete this.host.dataset.banner;
  }
}
