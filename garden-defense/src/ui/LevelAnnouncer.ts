import type { SfxName } from "../audio/sfx.ts";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents, SessionState } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { LevelDefinition } from "../levels/types.ts";
import type { Banner } from "./Banner.ts";

export interface LevelAnnouncerOptions {
  events: EventBus<GameEvents>;
  banner: Banner;
  levels: readonly LevelDefinition[];
  /** The game flow (tips only count down while playing). */
  session: { readonly state: SessionState };
  /** Preparation time left, so tips are only given before the first zombie. */
  prepLeft: () => number;
  audio?: { play(name: SfxName, options?: { pitch?: number; volume?: number; pan?: number }): boolean };
  /** Shows a short tip (the HUD toast). */
  tip?: (text: string, ms: number) => void;
  /** Tips to give first in a level (for example, about a plant just earned). */
  leadTips?: (level: LevelDefinition | null) => string[];
  /** Whether to play the short win/lose fanfare (false when the music plays its own victory or defeat piece). */
  fanfare?: () => boolean;
  /**
   * A zombie species arriving: its name and a line about it if this is the
   * player's first sighting (then it is remembered), else null.
   */
  newcomer?: (speciesId: string) => { name: string; line: string } | null;
}

/** Seconds into a level before its first tip, and between tips. */
const FIRST_TIP = 9;
const TIP_EVERY = 7.5;
const TIP_MS = 3800;

/**
 * Turns the level's events into the moments the player sees and hears: the
 * level's name as it starts (with its tips during the preparation time),
 * "Here they come!" at the first arrival, a horn and a warning glow on the
 * right edge before every big wave (a stronger one for the final wave), a
 * "New zombie!" introduction the first time a new kind of zombie turns up,
 * and the instant a level is won (fanfare) or lost (a glow at the house).
 */
export class LevelAnnouncer implements System {
  private readonly o: LevelAnnouncerOptions;
  private tips: string[] = [];
  private clock = 0;
  private nextTip = FIRST_TIP;
  private readonly off: (() => void)[] = [];

  constructor(options: LevelAnnouncerOptions) {
    this.o = options;
    const { events, banner } = options;
    const play = (name: SfxName, volume = 1) => options.audio?.play(name, { volume });
    this.off.push(
      events.on("level:started", ({ levelId, number, name }) => {
        const level = options.levels.find((l) => l.id === levelId);
        this.tips = [...(options.leadTips?.(level ?? null) ?? []), ...(level?.tips ?? [])];
        this.clock = 0;
        this.nextTip = FIRST_TIP;
        banner.hide();
        banner.show({ kicker: `Level ${number}`, title: name, sub: level?.tagline, tone: "intro", ms: 3600 });
        play("levelStart");
      }),
      events.on("wave:started", ({ wave, big }) => {
        if (wave === 1) {
          banner.show({ title: "Here they come!", tone: "go", ms: 1900 });
          play("waveStart");
        } else if (!big) {
          // A quieter cue for ordinary waves (big ones already had their horn).
          play("waveStart", 0.45);
        }
      }),
      events.on("enemy:spawned", ({ speciesId }) => {
        const intro = options.newcomer?.(speciesId);
        if (!intro) return;
        banner.show({ kicker: "New zombie!", title: intro.name, sub: intro.line, tone: "warn", ms: 3400 });
        play("bigWave", 0.5);
      }),
      events.on("wave:incoming", ({ final }) => {
        if (final) {
          banner.show({ title: "Final wave!", sub: "Hold the line!", tone: "final", ms: 3000 });
          banner.edge("right", "alarm", 4600);
          play("finalWave");
        } else {
          banner.show({ title: "A big wave is coming!", tone: "warn", ms: 2800 });
          banner.edge("right", "warn", 4600);
          play("bigWave");
        }
      }),
      events.on("level:ending", ({ result }) => {
        this.tips = [];
        if (result === "won") {
          banner.show({ title: "Garden saved!", tone: "win", ms: 2100 });
          if (options.fanfare?.() ?? true) play("victory");
        } else {
          banner.show({ title: "They got to the house!", tone: "lose", ms: 1900 });
          banner.edge("left", "alarm", 2400);
          if (options.fanfare?.() ?? true) play("defeat");
        }
      }),
      events.on("session:state", ({ state }) => {
        if (state === "menu" || state === "won" || state === "lost") {
          this.tips = [];
          banner.hide();
        }
      }),
    );
  }

  update(dt: number): void {
    if (this.o.session.state !== "playing" || this.tips.length === 0) return;
    this.clock += dt;
    if (this.clock < this.nextTip) return;
    // Tips belong to the calm before the first zombie; after that, focus is elsewhere.
    if (this.o.prepLeft() <= 2) {
      this.tips = [];
      return;
    }
    this.nextTip += TIP_EVERY;
    const tip = this.tips.shift();
    if (tip) this.o.tip?.(tip, TIP_MS);
  }

  dispose(): void {
    this.off.forEach((f) => f());
  }
}
