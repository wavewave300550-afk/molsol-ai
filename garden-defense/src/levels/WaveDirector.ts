import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { type LevelDefinition, levelEnemyCount, type WaveDefinition } from "./types.ts";

export interface WaveDirectorOptions {
  /** Lane rows enemies may arrive in. */
  rows: readonly number[];
  /** Puts an enemy in a lane. Returns false if it couldn't (the director tries again shortly). */
  spawn: (species: string, row: number) => boolean;
  /** The lanes of the enemies still in play (alive, not defeated). */
  active: () => Iterable<{ readonly row: number }>;
  events: EventBus<GameEvents>;
  random?: () => number;
}

export type DirectorState = "idle" | "prep" | "calm" | "warning" | "arriving" | "done";

/** Seconds between a big wave's banner and its first arrival. */
export const WARNING_TIME = 4.5;
/** No two arrivals anywhere closer together than this (seconds). */
export const MIN_GAP = 0.9;
/** No two arrivals in the same lane closer together than this (seconds)... */
export const LANE_GAP = 4;
/** ...or this during a big wave. */
export const LANE_GAP_BIG = 2.6;
/** How quickly a lane forgets its recent arrivals (seconds). */
const MEMORY = 25;
/** While holding back (too many on the lawn), check again this often. */
const HOLD_RETRY = 0.5;
/** Random variation on each gap, so arrivals never tick like a metronome. */
const JITTER = 0.12;

/**
 * Runs a level's arrivals. After the preparation time, waves come one after
 * another: each starts after a calm spell, and its enemies arrive one at a
 * time with gaps that shrink as the wave builds up. Big waves are announced
 * `WARNING_TIME` seconds ahead (`wave:incoming`) and the last wave is the
 * final wave.
 *
 * Fairness rules, so nothing ever feels sudden or cheap:
 * - arrivals are spread over all lanes at random, favouring lanes that have
 *   had fewer arrivals (lately, and over the level) and have fewer enemies in
 *   them now, and rarely the same lane twice running;
 * - a lane never gets two arrivals within `LANE_GAP` seconds (`LANE_GAP_BIG`
 *   in a big wave), and no two arrivals anywhere are closer than `MIN_GAP`;
 * - outside big waves, arrivals hold back while the level's `maxAlive`
 *   enemies are already on the lawn.
 *
 * Time only moves in `update`, so pausing the game (not updating) freezes
 * every countdown exactly where it is.
 */
export class WaveDirector implements System {
  private readonly o: WaveDirectorOptions;
  private readonly random: () => number;
  private level: LevelDefinition | null = null;
  private stateValue: DirectorState = "idle";
  /** Seconds left in the current prep/calm/warning, or until the next arrival. */
  private timer = 0;
  private waveIndex = -1;
  private queue: { species: string; rows: readonly number[] | undefined }[] = [];
  private arrivedInWave = 0;
  private time = 0;
  private readonly lastArrival = new Map<number, number>();
  private readonly recent = new Map<number, number>();
  /** Arrivals per lane over the whole level, so no lane ends up with far more than its share. */
  private readonly perLevel = new Map<number, number>();
  private lastRow: number | null = null;
  private total = 0;
  private arrived = 0;
  /** Running totals, for tests and diagnostics. */
  readonly stats = { arrivals: 0, holds: 0, laneWaits: 0 };

  constructor(options: WaveDirectorOptions) {
    this.o = options;
    this.random = options.random ?? Math.random;
  }

  get state(): DirectorState {
    return this.stateValue;
  }

  /** True once every enemy of the level has arrived. */
  get finished(): boolean {
    return this.stateValue === "done";
  }

  /** Share of the level's enemies that have arrived, 0..1. */
  get progress(): number {
    return this.total > 0 ? this.arrived / this.total : 0;
  }

  /** Where each big wave starts on the progress bar (0..1), in order. */
  get flags(): number[] {
    if (!this.level) return [];
    const flags: number[] = [];
    let before = 0;
    for (const wave of this.level.waves) {
      if (wave.big) flags.push(this.total > 0 ? before / this.total : 0);
      before += count(wave);
    }
    return flags;
  }

  /** 1-based number of the wave arriving now (or last arrived), 0 before the first. */
  get wave(): number {
    return this.waveIndex + 1;
  }

  get waves(): number {
    return this.level?.waves.length ?? 0;
  }

  /** True while a big wave is being announced or is arriving. */
  get bigWave(): boolean {
    return (this.stateValue === "warning" || this.stateValue === "arriving") && !!this.level?.waves[this.waveIndex]?.big;
  }

  /** True from the moment the final wave is announced (or starts arriving). */
  get finalWave(): boolean {
    return !!this.level && this.waveIndex === this.level.waves.length - 1 && this.stateValue !== "idle";
  }

  /** Seconds until the first enemy arrives (during preparation), else 0. */
  get prepLeft(): number {
    return this.stateValue === "prep" ? Math.max(0, this.timer) : 0;
  }

  get enemiesTotal(): number {
    return this.total;
  }

  get enemiesArrived(): number {
    return this.arrived;
  }

  /** Starts a level from the top: preparation time, then its waves. */
  start(level: LevelDefinition): void {
    this.reset();
    this.level = level;
    this.total = levelEnemyCount(level);
    this.stateValue = "prep";
    this.timer = level.prep;
    for (const row of this.o.rows) this.recent.set(row, 0);
  }

  /** Stops and forgets the level. */
  reset(): void {
    this.level = null;
    this.stateValue = "idle";
    this.timer = 0;
    this.waveIndex = -1;
    this.queue = [];
    this.arrivedInWave = 0;
    this.time = 0;
    this.lastArrival.clear();
    this.recent.clear();
    this.perLevel.clear();
    this.lastRow = null;
    this.total = 0;
    this.arrived = 0;
    this.stats.arrivals = 0;
    this.stats.holds = 0;
    this.stats.laneWaits = 0;
  }

  /** Stops sending anything more (the level is over), keeping the progress shown. */
  halt(): void {
    if (this.stateValue !== "idle") this.stateValue = "done";
  }

  /** Debug: ends the current calm spell (or preparation) right away. */
  hurry(): void {
    if (this.stateValue === "prep" || this.stateValue === "calm") this.timer = 0;
    else if (this.stateValue === "warning") this.timer = Math.min(this.timer, 0.5);
  }

  update(dt: number): void {
    const level = this.level;
    if (!level || this.stateValue === "idle" || this.stateValue === "done") return;
    this.time += dt;
    const fade = Math.exp(-dt / MEMORY);
    for (const [row, v] of this.recent) this.recent.set(row, v * fade);
    this.timer -= dt;
    // A long frame may cover several steps; never more than a handful.
    for (let guard = 0; guard < 8 && this.timer <= 0; guard++) {
      if (!this.step(level)) break;
    }
  }

  /** Advances one step whose time has come. Returns false to wait for the next frame. */
  private step(level: LevelDefinition): boolean {
    switch (this.stateValue) {
      case "prep":
      case "calm":
        this.beginWave(level, this.waveIndex + 1);
        return true;
      case "warning":
        this.startArrivals(level);
        return true;
      case "arriving":
        return this.arrive(level);
      default:
        return false;
    }
  }

  /** The calm before wave `index` is over: big waves get their warning first. */
  private beginWave(level: LevelDefinition, index: number): void {
    const wave = level.waves[index];
    if (!wave) {
      this.finish();
      return;
    }
    this.waveIndex = index;
    if (wave.big && this.stateValue !== "warning") {
      this.stateValue = "warning";
      this.timer += WARNING_TIME;
      this.o.events.emit("wave:incoming", this.waveInfo(level, index));
      return;
    }
    this.startArrivals(level);
  }

  private startArrivals(level: LevelDefinition): void {
    const wave = level.waves[this.waveIndex]!;
    this.queue = wave.enemies.flatMap((g) => Array.from({ length: g.count }, () => ({ species: g.species, rows: g.rows })));
    this.arrivedInWave = 0;
    this.stateValue = "arriving";
    this.timer = Math.max(this.timer, 0);
    this.o.events.emit("wave:started", this.waveInfo(level, this.waveIndex));
  }

  private arrive(level: LevelDefinition): boolean {
    const wave = level.waves[this.waveIndex]!;
    const next = this.queue[this.arrivedInWave];
    if (next === undefined) {
      this.endWave(level);
      return true;
    }
    // Ordinary arrivals give a struggling garden room to breathe.
    let active = 0;
    const perLane = new Map<number, number>();
    for (const enemy of this.o.active()) {
      active++;
      perLane.set(enemy.row, (perLane.get(enemy.row) ?? 0) + 1);
    }
    if (!wave.big && active >= level.maxAlive) {
      this.stats.holds++;
      this.timer = HOLD_RETRY;
      return false;
    }
    const row = this.pickLane(!!wave.big, perLane, next.rows);
    if (row === null || !this.o.spawn(next.species, row)) {
      this.stats.laneWaits++;
      this.timer = 0.25;
      return false;
    }
    this.lastArrival.set(row, this.time);
    this.recent.set(row, (this.recent.get(row) ?? 0) + 1);
    this.perLevel.set(row, (this.perLevel.get(row) ?? 0) + 1);
    this.lastRow = row;
    this.arrived++;
    this.arrivedInWave++;
    this.stats.arrivals++;
    if (this.arrivedInWave >= this.queue.length) {
      this.endWave(level);
      return true;
    }
    this.timer += Math.max(MIN_GAP, this.gap(wave, this.arrivedInWave));
    return true;
  }

  private endWave(level: LevelDefinition): void {
    const next = level.waves[this.waveIndex + 1];
    if (!next) {
      this.finish();
      return;
    }
    this.stateValue = "calm";
    // A big wave's warning is part of its calm spell (but always shown in full).
    this.timer += next.big ? Math.max(0, next.delay - WARNING_TIME) : next.delay;
  }

  private finish(): void {
    this.stateValue = "done";
    this.queue = [];
    this.o.events.emit("wave:allArrived", { total: this.total });
  }

  /** Seconds before arrival `i` (1-based within the wave): closing from spacing[0] to spacing[1]. */
  private gap(wave: WaveDefinition, i: number): number {
    const n = count(wave);
    const t = n > 2 ? (i - 1) / (n - 2) : 0;
    const base = wave.spacing[0] + (wave.spacing[1] - wave.spacing[0]) * Math.min(1, Math.max(0, t));
    return base * (1 + (this.random() * 2 - 1) * JITTER);
  }

  /**
   * A fair lane: one that hasn't had an arrival for a while, weighted towards
   * lanes with fewer arrivals (recently and over the level) and fewer
   * enemies in them now. `allowed` narrows the choice (a group aimed at a
   * few lanes); with a single lane allowed, the gap rules still pace it.
   */
  private pickLane(big: boolean, perLane: Map<number, number>, allowed?: readonly number[]): number | null {
    const minGap = big ? LANE_GAP_BIG : LANE_GAP;
    const rows = allowed ? this.o.rows.filter((r) => allowed.includes(r)) : this.o.rows;
    const weights: [number, number][] = [];
    let sum = 0;
    let least = Infinity;
    for (const row of rows) least = Math.min(least, this.perLevel.get(row) ?? 0);
    for (const row of rows) {
      const last = this.lastArrival.get(row);
      // A focused group needs a lane even if it is busy: the per-lane gap still applies.
      if (last !== undefined && this.time - last < minGap) continue;
      let w = 1 / (1 + 0.9 * (this.recent.get(row) ?? 0) + 0.6 * (perLane.get(row) ?? 0));
      // Lanes that have had more than their share this level are picked less.
      w /= 1 + 0.45 * ((this.perLevel.get(row) ?? 0) - least);
      if (row === this.lastRow) w *= 0.2;
      weights.push([row, w]);
      sum += w;
    }
    if (weights.length === 0) return null;
    let r = this.random() * sum;
    for (const [row, w] of weights) {
      r -= w;
      if (r <= 0) return row;
    }
    return weights[weights.length - 1]![0];
  }

  private waveInfo(level: LevelDefinition, index: number): GameEvents["wave:started"] {
    const wave = level.waves[index]!;
    return { wave: index + 1, waves: level.waves.length, big: !!wave.big, final: index === level.waves.length - 1, count: count(wave) };
  }
}

function count(wave: WaveDefinition): number {
  let n = 0;
  for (const g of wave.enemies) n += g.count;
  return n;
}
