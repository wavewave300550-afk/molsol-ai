import { Group, Vector3 } from "three";
import { EventBus } from "../../src/core/EventBus.ts";
import type { GameEvents } from "../../src/core/events.ts";
import type { BloomBud } from "../../src/economy/BloomBuds.ts";
import { createEnemyRegistry } from "../../src/enemies/index.ts";
import { createBattlefield } from "../../src/game/createBattlefield.ts";
import { LevelSession } from "../../src/game/LevelSession.ts";
import { GridLayout } from "../../src/grid/GridLayout.ts";
import { GridModel } from "../../src/grid/GridModel.ts";
import { LEVELS } from "../../src/levels/levels.ts";
import { ProgressStore, type StorageLike } from "../../src/levels/ProgressStore.ts";
import type { LevelDefinition } from "../../src/levels/types.ts";
import { isPlantUnlocked } from "../../src/levels/unlocks.ts";
import { createPlantRegistry } from "../../src/plants/index.ts";
import type { PlacedPlant } from "../../src/plants/PlantSystem.ts";

/** A small deterministic random source (mulberry32). */
export function seeded(seed: number): () => number {
  let a = Math.floor(seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A plain in-memory `localStorage`. */
export function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

/**
 * The whole game minus the renderer and the DOM: the real battlefield (every
 * battle system in its pausable group), the wave director, saved progress and
 * the level flow, stepped by hand with fixed time steps.
 */
export function createTestGame(options: { seed?: number; levels?: readonly LevelDefinition[]; storage?: StorageLike | null } = {}) {
  const levels = options.levels ?? LEVELS;
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const lanes = [0, 1, 2, 3, 4].map((row) => ({
    row,
    z: layout.laneZ(row),
    entry: new Vector3(layout.bounds.maxX + 3, layout.surfaceY, layout.laneZ(row)),
  }));
  const random = seeded(options.seed ?? 1);
  let inputEnabled = true;
  const plantRegistry = createPlantRegistry();
  const field = createBattlefield({
    layout,
    grid,
    registry: plantRegistry,
    enemyRegistry: createEnemyRegistry(),
    lanes,
    events,
    layers: { defenders: new Group(), enemies: new Group(), projectiles: new Group(), effects: new Group() },
    curb: 1.2,
    input: (enabled) => {
      inputEnabled = enabled;
    },
    random,
  });
  const progress = new ProgressStore(
    levels.map((l) => l.id),
    options.storage === undefined ? memoryStorage() : options.storage,
  );
  const session = new LevelSession({ levels, field, director: field.director, progress, events });
  let clock = 0;
  return {
    layout,
    grid,
    events,
    field,
    plantRegistry,
    progress,
    session,
    levels,
    random,
    get input() {
      return inputEnabled;
    },
    /** Real time passed (pauses included). */
    get clock() {
      return clock;
    },
    /** Runs the game for `seconds`, as the browser would: the battle group, then the level flow. */
    step(seconds: number, dt = 1 / 30, each?: () => void) {
      const steps = Math.round(seconds / dt);
      for (let i = 0; i < steps; i++) {
        clock += dt;
        field.group.update(dt);
        session.update(dt);
        each?.();
      }
    },
  };
}

export type TestGame = ReturnType<typeof createTestGame>;

/** How a simulated player plays. */
export interface BotProfile {
  readonly name: string;
  /** Seconds between noticing a bud and tapping it. */
  readonly reaction: number;
  /** Chance of ever tapping a given bud. */
  readonly attention: number;
  /** Lantern Blooms it aims to have. */
  readonly lanterns: number;
  /** Seed Blasters per row it builds up to once its Lanterns are in. */
  readonly blastersPerRow: number;
  /** Seconds between decisions (one purchase at most per decision). */
  readonly think: number;
  /**
   * Uses the earned plants: Thorn Bastions (or Shy Mimosas) in front, Sticky
   * Dew and a Maple Cyclone per row, Burst Balsams on crowds, Pitchers where
   * small zombies stream in, and a cheap decoy for Acrobats to waste their
   * leap on.
   */
  readonly tactics: boolean;
}

export const PROFILES = {
  /** Barely tries: slow, misses buds, few Lanterns, one Blaster per row. */
  lazy: { name: "lazy", reaction: 3.2, attention: 0.6, lanterns: 3, blastersPerRow: 1, think: 1.5, tactics: false },
  /** A first-time player. */
  casual: { name: "casual", reaction: 2.2, attention: 0.8, lanterns: 5, blastersPerRow: 2, think: 1, tactics: false },
  /** Knows the game, and uses every plant it has earned. */
  good: { name: "good", reaction: 1.1, attention: 0.97, lanterns: 8, blastersPerRow: 3, think: 0.4, tactics: true },
} as const satisfies Record<string, BotProfile>;

export interface PlayResult {
  readonly level: string;
  readonly profile: string;
  readonly outcome: "won" | "lost" | "timeout";
  /** Battle seconds until the result. */
  readonly time: number;
  readonly flowers: number;
  readonly plantsLost: number;
  readonly defeated: number;
  readonly gathered: number;
  readonly purchases: number;
  /** How close any zombie came to the house end of the lawn (world X; lower is closer). */
  readonly closest: number;
  /** Most zombies on the lawn at once. */
  readonly peakAlive: number;
  /** Shortest gap between two arrivals anywhere, and in the same lane (seconds). */
  readonly minGap: number;
  readonly minLaneGap: number;
  readonly arrivalsPerRow: number[];
}

const LANTERN = "lantern-bloom";
const BLASTER = "seed-blaster";
const THORN = "thorn-bastion";
const BALSAM = "burst-balsam";
const DEW = "sticky-dew";
const MAPLE = "maple-cyclone";
const MIMOSA = "shy-mimosa";
const PITCHER = "devouring-pitcher";
/** Pitchers stand just behind the wall; a Maple sits with the Lanterns; a decoy at the far edge. */
const PITCHER_COLS = [5, 4];
const MAPLE_COLS = [1, 2, 0, 3];
const DECOY_COL = 8;
/** Thorn Bastions stand in front of the Blasters; one Sticky Dew per row sits among them. */
const THORN_COLS = [6, 7];
const DEW_COLS = [3, 2, 4];
/** Where each plant goes: Lanterns at the back, Blasters in front of them. */
const LANTERN_SPOTS = [0, 1].flatMap((col) => [2, 1, 3, 0, 4].map((row) => ({ row, col })));
const BLASTER_COLS = [2, 1, 3, 4, 5];

/**
 * Plays a level to the end with a simple, human-like strategy: tap buds
 * (after a reaction delay, missing some), put a Blaster in any row a zombie
 * walks into, build Lanterns up to a target, then thicken the defence row by
 * row. Used for the balance tests and `npm run balance`.
 */
export function autoplay(game: TestGame, level: LevelDefinition, profile: BotProfile, seed = 1, limit = 900): PlayResult {
  const rng = seeded(seed * 7919 + 13);
  const { field, session } = game;
  const { buds, plants, enemies, shop } = field;
  const plan = new Map<BloomBud, number>();
  const arrivals: { t: number; row: number }[] = [];
  let thinkClock = 0;
  let closest = Infinity;
  let peakAlive = 0;
  const off = game.events.on("enemy:spawned", ({ row }) => arrivals.push({ t: field.time, row }));
  if (!session.start(level.id)) throw new Error(`Level ${level.id} is locked`);

  const living = (id: string) => plants.plants.filter((p) => p.species.id === id && plants.isAlive(p));
  // Only plants the campaign has handed out by now (and that exist in this build), and the level allows.
  const has = (id: string) =>
    game.plantRegistry.get(id) !== undefined && isPlantUnlocked(id, game.levels, game.progress) && (!level.roster || level.roster.includes(id));
  const tactics = profile.tactics;
  const canThorn = tactics && has(THORN);
  const canBalsam = tactics && has(BALSAM);
  const canDew = tactics && has(DEW);
  const canMaple = tactics && has(MAPLE);
  const canMimosa = tactics && has(MIMOSA);
  const canPitcher = tactics && has(PITCHER);
  // The main shooter: Seed Blasters, or Maples on a day without them.
  const SHOOTER = has(BLASTER) ? BLASTER : has(MAPLE) ? MAPLE : DEW;
  const lanternGoal = has(LANTERN) ? profile.lanterns : 0;
  const tryBuy = (id: string, cell: { row: number; col: number }) => plants.at(cell) === null && shop.check(id) === null && shop.buy(id, cell).ok;
  const { tileSize } = game.layout;
  const minX = game.layout.bounds.minX;
  const colAt = (x: number) => Math.floor((x - minX) / tileSize);
  /** A Burst Balsam just ahead of a bunch of zombies (or one furious Diva) close to the plants. */
  const balsamTarget = (active: typeof enemies.enemies) => {
    let best: { row: number; col: number; score: number } | null = null;
    for (const e of active) {
      const col = colAt(e.x) - 1;
      if (col < 1 || col > 6) continue;
      const near = active.filter((o) => Math.abs(o.row - e.row) <= 1 && Math.abs(o.x - e.x) <= tileSize * 1.5).length;
      const furious = e.model.enraged ? 2 : 0;
      const score = near + furious;
      if (score >= 3 && (!best || score > best.score) && plants.at({ row: e.row, col }) === null) best = { row: e.row, col, score };
    }
    return best;
  };

  const think = () => {
    // Buds: notice each one once, and tap it after the reaction time (if noticed at all).
    for (const bud of buds.buds) {
      if (!buds.isCollectable(bud) || plan.has(bud)) continue;
      plan.set(bud, rng() < profile.attention ? field.time + profile.reaction * (0.7 + rng() * 0.6) : Infinity);
    }
    for (const [bud, at] of plan) {
      if (!buds.buds.includes(bud)) plan.delete(bud);
      else if (field.time >= at && buds.isCollectable(bud)) {
        buds.collect(bud);
        plan.delete(bud);
      }
    }
    // One purchase per decision, most urgent first.
    const active = enemies.enemies.filter((e) => enemies.isActive(e));
    const shooters = [...living(SHOOTER), ...(SHOOTER === MAPLE ? [] : living(MAPLE))];
    const guards = (row: number) => shooters.filter((p) => p.tile.row === row).length;
    // A Diva counts double: she is tougher, and once her wig is off she charges.
    const threat = (e: (typeof active)[number]) => (e.species.id === "diva" ? 2 : 1);
    const rowHas = (id: string, row: number) => living(id).some((p) => p.tile.row === row);
    const zombies = (row: number) => active.reduce((n, e) => n + (e.row === row ? threat(e) : 0), 0);
    // A row needs a Blaster for every two zombies in it (one can't stop a crowd in time).
    const rowsInNeed = [...new Set(active.sort((a, b) => a.x - b.x).map((e) => e.row))].filter((row) => guards(row) < Math.ceil(zombies(row) / 2));
    // An emergency first: a crowd (or an enraged Diva) bearing down gets a balsam in its path.
    if (canBalsam) {
      const target = balsamTarget(active);
      if (target && tryBuy(BALSAM, target)) return;
    }
    if (rowsInNeed.length > 0) {
      for (const row of rowsInNeed) for (const col of BLASTER_COLS) if (tryBuy(SHOOTER, { row, col })) return;
      return; // save up for it
    }
    // An Acrobat on his way to a row with no decoy: give him something cheap to jump over first.
    if (tactics && has(LANTERN)) {
      for (const e of active) {
        // Only while there's still time to plant it before he gets there.
        if (!e.species.vault || e.vaulted || e.x < minX + tileSize * (DECOY_COL + 0.5) + 2.2) continue;
        const front = plants.plants.filter((p) => p.tile.row === e.row && plants.isAlive(p)).reduce((m, p) => Math.max(m, p.tile.col), -1);
        if (front >= DECOY_COL - 1 || front < 0) continue;
        if (tryBuy(LANTERN, { row: e.row, col: DECOY_COL })) return;
      }
    }
    // A Pitcher in each row small zombies keep coming down (behind the wall, if any).
    if (canPitcher && living(LANTERN).length >= Math.min(4, lanternGoal)) {
      for (const row of [...new Set(active.filter((e) => e.species.swallowable).map((e) => e.row))]) {
        if (guards(row) === 0 || rowHas(PITCHER, row)) continue;
        for (const col of PITCHER_COLS) if (tryBuy(PITCHER, { row, col })) return;
      }
    }
    // A guarded row with a zombie on the way gets a thorny wall in front of its Blasters.
    // (A Shy Mimosa if the Thorn Bastion's card is still regrowing.)
    if ((canThorn || canMimosa) && living(LANTERN).length >= Math.min(4, lanternGoal)) {
      const walls = [...living(THORN), ...living(MIMOSA)];
      for (const row of [...new Set(active.map((e) => e.row))]) {
        if (guards(row) === 0 || walls.some((w) => w.tile.row === row)) continue;
        for (const col of THORN_COLS) if ((canThorn && tryBuy(THORN, { row, col })) || (canMimosa && tryBuy(MIMOSA, { row, col }))) return;
      }
    }
    if (living(LANTERN).length < lanternGoal) {
      for (const spot of LANTERN_SPOTS) if (tryBuy(LANTERN, spot)) return;
      return; // wait for the Lantern card (or the energy)
    }
    // Thicken the defence, busiest rows first.
    const rows = [0, 1, 2, 3, 4].sort((a, b) => zombies(b) - zombies(a));
    // A Sticky Dew in every row once each has a Blaster: everything else gets more shots in.
    if (canDew && rows.every((row) => guards(row) >= 1)) {
      const dews = living(DEW);
      for (const row of rows) {
        if (dews.some((d) => d.tile.row === row)) continue;
        for (const col of DEW_COLS) if (tryBuy(DEW, { row, col })) return;
        return;
      }
    }
    // A Maple Cyclone in each busy row: its seeds cut through the whole queue.
    if (canMaple && SHOOTER !== MAPLE && rows.every((row) => guards(row) >= 1)) {
      for (const row of rows) {
        if (rowHas(MAPLE, row) || zombies(row) < 1) continue;
        for (const col of MAPLE_COLS) if (tryBuy(MAPLE, { row, col })) return;
        return;
      }
    }
    for (let want = 1; want <= profile.blastersPerRow; want++) {
      for (const row of rows) {
        if (guards(row) >= want) continue;
        for (const col of BLASTER_COLS) if (tryBuy(SHOOTER, { row, col })) return;
        return;
      }
    }
  };

  const dt = 1 / 30;
  let elapsed = 0;
  while (session.state === "playing" && elapsed < limit) {
    game.step(dt, dt);
    elapsed += dt;
    thinkClock -= dt;
    if (thinkClock <= 0 && session.state === "playing" && !session.concluding) {
      thinkClock = profile.think;
      think();
    }
    let alive = 0;
    for (const e of enemies.enemies) {
      if (!enemies.isActive(e)) continue;
      alive++;
      closest = Math.min(closest, e.x);
    }
    peakAlive = Math.max(peakAlive, alive);
  }
  off();
  const stats = field.stats();
  const outcome = session.state === "won" ? "won" : session.state === "lost" ? "lost" : "timeout";
  let minGap = Infinity;
  let minLaneGap = Infinity;
  const perRow = [0, 0, 0, 0, 0];
  for (let i = 0; i < arrivals.length; i++) {
    const a = arrivals[i]!;
    perRow[a.row]!++;
    if (i > 0) minGap = Math.min(minGap, a.t - arrivals[i - 1]!.t);
    for (let j = i - 1; j >= 0; j--) {
      if (arrivals[j]!.row === a.row) {
        minLaneGap = Math.min(minLaneGap, a.t - arrivals[j]!.t);
        break;
      }
    }
  }
  return {
    level: level.id,
    profile: profile.name,
    outcome,
    time: field.time,
    flowers: session.result?.stars ?? 0,
    plantsLost: stats.plantsLost,
    defeated: stats.defeated,
    gathered: stats.gathered,
    purchases: shop.stats.purchases,
    closest,
    peakAlive,
    minGap,
    minLaneGap,
    arrivalsPerRow: perRow,
  };
}
