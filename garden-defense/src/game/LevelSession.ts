import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents, LevelResult, SessionState } from "../core/events.ts";
import type { System } from "../core/System.ts";
import type { ProgressStore } from "../levels/ProgressStore.ts";
import type { LevelDefinition } from "../levels/types.ts";
import type { WaveDirector } from "../levels/WaveDirector.ts";

/** What the game flow needs from the battlefield (see `createBattlefield`). */
export interface Battlefield {
  /**
   * Back to a clean lawn: no plants, enemies, seeds, buds or particles; the
   * level's starting energy and sky; every card ready; every timer at zero.
   * `null` resets to an empty, idle garden (the level select backdrop).
   */
  reset(level: LevelDefinition | null): void;
  /** Battle systems ticking (true) or frozen in place (false). */
  setRunning(running: boolean): void;
  /** Planting and collecting allowed. */
  setInput(enabled: boolean): void;
  /** Enemies still in play: alive and not yet defeated. */
  activeEnemies(): number;
  /** Removes every enemy at once (debug shortcuts). */
  clearEnemies(): void;
  /** Sends every bud on the lawn to the counter. */
  collectAll(): void;
  /** Seconds the battle has run since the last reset (pauses excluded). */
  readonly time: number;
  /** Totals since the last reset. */
  stats(): { plantsLost: number; defeated: number; gathered: number };
}

export interface LevelSessionOptions {
  levels: readonly LevelDefinition[];
  field: Battlefield;
  director: WaveDirector;
  progress: ProgressStore;
  events: EventBus<GameEvents>;
}

/** Seconds between the last zombie falling and the victory screen (its fall, the buds flying home). */
export const VICTORY_BEAT = 2.2;
/** Seconds between a zombie reaching the house and the defeat screen. */
export const DEFEAT_BEAT = 1.8;

/** Flowers for a won level: 3 with no plant lost, 2 with at most two lost, else 1. */
export function flowersFor(plantsLost: number): number {
  return plantsLost === 0 ? 3 : plantsLost <= 2 ? 2 : 1;
}

/**
 * The game flow: level select → playing ⇄ paused → won / lost → (next,
 * restart, or back to the level select). DOM-free, so it is fully testable;
 * the screens listen to `session:state` and the `level:*` events.
 *
 * - A level is won only when every scheduled enemy has arrived and every one
 *   of them has been defeated; it is lost the moment one reaches the house.
 *   Either way there is a short beat (the last fall, the intruder shambling
 *   on) before the result screen, during which input is off.
 * - Pausing freezes the whole battle (its systems are simply not ticked).
 * - Starting, restarting or changing level always resets the battlefield
 *   completely first.
 */
export class LevelSession implements System {
  private readonly o: LevelSessionOptions;
  private stateValue: SessionState = "menu";
  private current: LevelDefinition | null = null;
  private ending: { result: "won" | "lost"; timer: number; outcome: LevelResult | null } | null = null;
  private lastResult: LevelResult | null = null;

  constructor(options: LevelSessionOptions) {
    this.o = options;
    options.events.on("enemy:reachedHouse", ({ row }) => this.lose(row));
    options.field.reset(null);
    options.field.setRunning(false);
    options.field.setInput(false);
  }

  get state(): SessionState {
    return this.stateValue;
  }

  get level(): LevelDefinition | null {
    return this.current;
  }

  /** The last win's result (for the victory screen). */
  get result(): LevelResult | null {
    return this.lastResult;
  }

  /** True during the short beat between the deciding moment and the result screen. */
  get concluding(): boolean {
    return this.ending !== null;
  }

  /** The level after the current one, if it exists and is open. */
  get nextLevel(): LevelDefinition | null {
    if (!this.current) return null;
    const i = this.o.levels.indexOf(this.current);
    const next = this.o.levels[i + 1];
    return next && this.o.progress.isUnlocked(next.id) ? next : null;
  }

  /** Starts (or restarts) a level from scratch. Locked or unknown levels are refused. */
  start(id: string): boolean {
    const level = this.o.levels.find((l) => l.id === id);
    if (!level || !this.o.progress.isUnlocked(id)) return false;
    this.current = level;
    this.ending = null;
    this.lastResult = null;
    this.o.field.reset(level);
    this.o.director.start(level);
    this.o.field.setRunning(true);
    this.o.field.setInput(true);
    this.o.progress.recordPlay(id);
    this.setState("playing");
    this.o.events.emit("level:started", { levelId: level.id, number: level.number, name: level.name });
    return true;
  }

  restart(): boolean {
    return this.current ? this.start(this.current.id) : false;
  }

  /** On to the next level (after a win). */
  next(): boolean {
    const next = this.nextLevel;
    return next ? this.start(next.id) : false;
  }

  /** Back to the level select: the garden is cleared and goes quiet. */
  toMenu(): void {
    this.ending = null;
    this.current = null;
    this.o.director.reset();
    this.o.field.reset(null);
    this.o.field.setRunning(false);
    this.o.field.setInput(false);
    this.setState("menu");
  }

  /** Freezes the battle. Only while playing (not during the end-of-level beat). */
  pause(): boolean {
    if (this.stateValue !== "playing" || this.ending) return false;
    this.o.field.setRunning(false);
    this.o.field.setInput(false);
    this.setState("paused");
    return true;
  }

  resume(): boolean {
    if (this.stateValue !== "paused") return false;
    this.o.field.setRunning(true);
    this.o.field.setInput(true);
    this.setState("playing");
    return true;
  }

  togglePause(): boolean {
    return this.stateValue === "paused" ? this.resume() : this.pause();
  }

  update(dt: number): void {
    if (this.stateValue !== "playing") return;
    if (this.ending) {
      this.ending.timer -= dt;
      if (this.ending.timer <= 0) this.conclude();
      return;
    }
    if (this.o.director.finished && this.o.field.activeEnemies() === 0) this.win();
  }

  /** Debug: wins the level now (as if the last zombie just fell). */
  forceWin(): void {
    if (this.stateValue !== "playing" || this.ending) return;
    this.o.director.halt();
    this.o.field.clearEnemies();
    this.win();
  }

  /** Debug: loses the level now. */
  forceLose(): void {
    this.lose();
  }

  private win(): void {
    const level = this.current;
    if (!level || this.ending) return;
    const stats = this.o.field.stats();
    const stars = flowersFor(stats.plantsLost);
    // Saved at once, so closing the page during the celebration keeps the win.
    const outcome = this.o.progress.recordWin(level.id, stars);
    const result: LevelResult = {
      levelId: level.id,
      number: level.number,
      stars,
      plantsLost: stats.plantsLost,
      defeated: stats.defeated,
      gathered: stats.gathered,
      time: this.o.field.time,
      firstClear: outcome.firstClear,
      improved: outcome.improved,
      unlocked: outcome.unlocked,
      // A new plant for the seed tray, the first time a level that offers one is won.
      plant: outcome.firstClear ? (level.reward ?? null) : null,
    };
    this.ending = { result: "won", timer: VICTORY_BEAT, outcome: result };
    this.o.field.setInput(false);
    this.o.field.collectAll();
    this.o.events.emit("level:ending", { levelId: level.id, result: "won", row: null });
  }

  private lose(row: number | null = null): void {
    const level = this.current;
    if (this.stateValue !== "playing" || this.ending || !level) return;
    this.ending = { result: "lost", timer: DEFEAT_BEAT, outcome: null };
    this.o.director.halt();
    this.o.field.setInput(false);
    this.o.events.emit("level:ending", { levelId: level.id, result: "lost", row });
  }

  private conclude(): void {
    const ending = this.ending;
    const level = this.current;
    this.ending = null;
    if (!ending || !level) return;
    this.o.field.setRunning(false);
    if (ending.result === "won" && ending.outcome) {
      this.lastResult = ending.outcome;
      this.setState("won");
      this.o.events.emit("level:won", ending.outcome);
    } else {
      this.setState("lost");
      this.o.events.emit("level:lost", { levelId: level.id, number: level.number, defeated: this.o.field.stats().defeated });
    }
  }

  private setState(state: SessionState): void {
    this.stateValue = state;
    this.o.events.emit("session:state", { state, levelId: this.current?.id ?? null });
  }
}
