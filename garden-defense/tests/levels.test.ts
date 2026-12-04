import assert from "node:assert/strict";
import { test } from "node:test";
import { SystemGroup } from "../src/core/SystemGroup.ts";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents, WaveInfo } from "../src/core/events.ts";
import { createEnemyRegistry } from "../src/enemies/index.ts";
import { LEVELS, levelById, nextLevel } from "../src/levels/levels.ts";
import { PROGRESS_KEY, ProgressStore } from "../src/levels/ProgressStore.ts";
import { type LevelDefinition, levelEnemyCount } from "../src/levels/types.ts";
import { WARNING_TIME, WaveDirector } from "../src/levels/WaveDirector.ts";
import { memoryStorage, seeded } from "./support/autoplay.ts";

// ---------------------------------------------------------------------------
// Level definitions
// ---------------------------------------------------------------------------

test("there are five levels, numbered in order with unique ids", () => {
  assert.equal(LEVELS.length, 5);
  assert.deepEqual(
    LEVELS.map((l) => l.number),
    [1, 2, 3, 4, 5],
  );
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, LEVELS.length);
  assert.equal(levelById("level-3")?.name, LEVELS[2]!.name);
  assert.equal(nextLevel("level-4")?.id, "level-5");
  assert.equal(nextLevel("level-5"), undefined);
  assert.equal(levelById("nope"), undefined);
});

test("every level is well formed", () => {
  const enemies = createEnemyRegistry();
  for (const level of LEVELS) {
    assert.ok(level.name.length > 0 && level.tagline.length > 0, level.id);
    assert.ok(level.prep >= 20, `${level.id}: at least 20 s to prepare`);
    assert.ok(level.startingEnergy >= 50, `${level.id}: can plant something at once`);
    assert.ok(level.maxAlive >= 3, level.id);
    assert.ok(level.sky.interval > 0 && level.sky.firstDelay >= 0, level.id);
    assert.match(level.theme[0], /^#[0-9a-f]{6}$/i);
    assert.match(level.theme[1], /^#[0-9a-f]{6}$/i);
    assert.ok(level.waves.length >= 3, level.id);
    assert.equal(level.waves[0]!.delay, 0, `${level.id}: the first wave comes straight after the preparation`);
    assert.ok(!level.waves[0]!.big, `${level.id}: the first wave is never a big one`);
    assert.ok(level.waves.at(-1)!.big, `${level.id}: the final wave is big`);
    for (const [i, wave] of level.waves.entries()) {
      const count = wave.enemies.reduce((n, g) => n + g.count, 0);
      assert.ok(count > 0, `${level.id} wave ${i + 1} sends someone`);
      for (const group of wave.enemies) assert.ok(enemies.get(group.species), `${group.species} exists`);
      const [start, end] = wave.spacing;
      assert.ok(start >= end && end >= 0, `${level.id} wave ${i + 1}: arrivals speed up, never slow down`);
      if (i > 0) assert.ok(wave.delay >= 8, `${level.id} wave ${i + 1}: a calm spell before it`);
      if (wave.big) assert.ok(wave.delay >= WARNING_TIME, `${level.id} wave ${i + 1}: room for the warning`);
      if (count > 1) assert.ok(end >= 1, `${level.id} wave ${i + 1}: never a sudden pile-up`);
    }
  }
});

test("difficulty ramps up level by level", () => {
  const totals = LEVELS.map(levelEnemyCount);
  const bigs = LEVELS.map((l) => l.waves.filter((w) => w.big).length);
  for (let i = 1; i < LEVELS.length; i++) {
    const [a, b] = [LEVELS[i - 1]!, LEVELS[i]!];
    assert.ok(totals[i]! > totals[i - 1]!, `${b.id} sends more zombies than ${a.id}`);
    assert.ok(bigs[i]! >= bigs[i - 1]!, `${b.id} has at least as many big waves`);
    assert.ok(b.waves.length >= a.waves.length, `${b.id} has at least as many waves`);
    assert.ok(b.startingEnergy <= a.startingEnergy, `${b.id} starts with no more energy`);
    assert.ok(b.sky.interval >= a.sky.interval, `${b.id}: sky buds no faster`);
  }
  assert.deepEqual(totals, [11, 23, 35, 49, 71]);
});

// ---------------------------------------------------------------------------
// Wave director
// ---------------------------------------------------------------------------

interface Arrival {
  t: number;
  row: number;
  wave: number;
  big: boolean;
}

/** A director with a fake lawn: arrivals are logged; `alive` says how many are still out. */
function directed(seed = 3, options: { alive?: () => { row: number }[]; refuse?: () => boolean } = {}) {
  const events = new EventBus<GameEvents>();
  const arrivals: Arrival[] = [];
  const log: { t: number; type: string; info: WaveInfo | { total: number } }[] = [];
  let t = 0;
  let wave = 0;
  let big = false;
  const director = new WaveDirector({
    rows: [0, 1, 2, 3, 4],
    spawn: (_species, row) => {
      if (options.refuse?.()) return false;
      arrivals.push({ t, row, wave, big });
      return true;
    },
    active: () => options.alive?.() ?? [],
    events,
    random: seeded(seed),
  });
  events.on("wave:incoming", (info) => log.push({ t, type: "incoming", info }));
  events.on("wave:started", (info) => {
    wave = info.wave;
    big = info.big;
    log.push({ t, type: "started", info });
  });
  events.on("wave:allArrived", (info) => log.push({ t, type: "allArrived", info }));
  const step = (seconds: number, dt = 1 / 30) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      t += dt;
      director.update(dt);
    }
  };
  return { director, arrivals, log, step, events, now: () => t };
}

test("nobody arrives during the preparation time; the first zombie comes right after it", () => {
  for (const level of LEVELS) {
    const d = directed();
    d.director.start(level);
    assert.equal(d.director.state, "prep");
    assert.ok(Math.abs(d.director.prepLeft - level.prep) < 1e-9);
    d.step(level.prep - 0.1);
    assert.equal(d.arrivals.length, 0, `${level.id}: quiet while preparing`);
    assert.ok(d.director.prepLeft > 0 && d.director.prepLeft < 0.2);
    d.step(0.2);
    assert.equal(d.arrivals.length, 1, `${level.id}: first arrival on time`);
    assert.ok(Math.abs(d.arrivals[0]!.t - level.prep) < 0.05);
    assert.equal(d.director.prepLeft, 0);
  }
});

test("every scheduled enemy arrives exactly once, then the director is finished", () => {
  for (const level of LEVELS) {
    const d = directed(11);
    d.director.start(level);
    d.step(1200);
    assert.equal(d.arrivals.length, levelEnemyCount(level), level.id);
    assert.equal(d.director.enemiesArrived, levelEnemyCount(level));
    assert.equal(d.director.progress, 1);
    assert.ok(d.director.finished);
    const done = d.log.filter((e) => e.type === "allArrived");
    assert.equal(done.length, 1);
    assert.deepEqual(done[0]!.info, { total: levelEnemyCount(level) });
    // Waves start in order, each exactly once.
    const started = d.log.filter((e) => e.type === "started").map((e) => (e.info as WaveInfo).wave);
    assert.deepEqual(
      started,
      level.waves.map((_, i) => i + 1),
    );
  }
});

test("big waves are announced a few seconds before they arrive; the last is the final wave", () => {
  for (const level of LEVELS) {
    const d = directed(5);
    d.director.start(level);
    d.step(1200);
    const incoming = d.log.filter((e) => e.type === "incoming");
    const bigWaves = level.waves.map((w, i) => (w.big ? i + 1 : 0)).filter(Boolean);
    assert.deepEqual(
      incoming.map((e) => (e.info as WaveInfo).wave),
      bigWaves,
      level.id,
    );
    for (const warn of incoming) {
      const info = warn.info as WaveInfo;
      const start = d.log.find((e) => e.type === "started" && (e.info as WaveInfo).wave === info.wave)!;
      assert.ok(Math.abs(start.t - warn.t - WARNING_TIME) < 0.05, `${level.id} wave ${info.wave}: warned ${WARNING_TIME}s ahead`);
      assert.equal(info.big, true);
      assert.equal(info.final, info.wave === level.waves.length);
    }
    // Ordinary waves come unannounced.
    const ordinary = d.log.filter((e) => e.type === "started" && !(e.info as WaveInfo).big);
    assert.equal(ordinary.length, level.waves.length - bigWaves.length);
  }
});

test("waves get closer together and busier as a level goes on", () => {
  const level = LEVELS[4]!;
  const d = directed(2);
  d.director.start(level);
  d.step(1200);
  const gapsOf = (wave: number) => {
    const ts = d.arrivals.filter((a) => a.wave === wave).map((a) => a.t);
    return ts.slice(1).map((t, i) => t - ts[i]!);
  };
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  // Inside a wave, arrivals speed up...
  const first = gapsOf(2);
  assert.ok(first.at(-1)! < first[0]! + 0.5, "gaps shrink through a wave");
  // ...and big waves are much denser than the opening wave.
  assert.ok(mean(gapsOf(8)) < mean(gapsOf(1)) / 2);
});

test("arrivals are spread fairly: every lane is used, never two in one lane too close together", () => {
  for (const level of LEVELS) {
    for (const seed of [1, 2, 3, 4]) {
      const d = directed(seed);
      d.director.start(level);
      d.step(1200);
      const perRow = [0, 0, 0, 0, 0];
      for (let i = 0; i < d.arrivals.length; i++) {
        const a = d.arrivals[i]!;
        perRow[a.row]!++;
        if (i > 0) assert.ok(a.t - d.arrivals[i - 1]!.t >= 0.9 - 1e-6, `${level.id}: arrivals at least 0.9 s apart`);
        const before = d.arrivals.slice(0, i).reverse().find((b) => b.row === a.row);
        if (before) {
          const gap = a.t - before.t;
          assert.ok(gap >= (a.big ? 2.6 : 4) - 0.05, `${level.id} seed ${seed}: lane ${a.row} refilled after only ${gap.toFixed(2)} s`);
        }
      }
      const total = d.arrivals.length;
      if (total >= 20) {
        for (const n of perRow) assert.ok(n >= total * 0.1 && n <= total * 0.32, `${level.id} seed ${seed}: lanes ${perRow.join("/")}`);
      } else {
        assert.ok(perRow.filter((n) => n > 0).length >= 4, `${level.id}: uses (nearly) every lane`);
      }
      // Rarely the same lane twice running.
      let repeats = 0;
      for (let i = 1; i < total; i++) if (d.arrivals[i]!.row === d.arrivals[i - 1]!.row) repeats++;
      assert.ok(repeats <= Math.max(2, total * 0.15), `${level.id}: ${repeats} back-to-back repeats`);
    }
  }
});

test("ordinary waves hold back while the lawn is crowded; big waves still come", () => {
  const level: LevelDefinition = {
    ...LEVELS[0]!,
    prep: 1,
    maxAlive: 2,
    waves: [
      { delay: 0, enemies: [{ species: "wanderer", count: 4 }], spacing: [1, 1] },
      { delay: 10, enemies: [{ species: "wanderer", count: 4 }], spacing: [1, 1], big: true },
    ],
  };
  let crowd: { row: number }[] = [];
  const d = directed(1, { alive: () => crowd });
  d.director.start(level);
  d.step(1.1);
  assert.equal(d.arrivals.length, 1);
  crowd = [{ row: 0 }, { row: 1 }]; // two still out: the limit
  d.step(30);
  assert.equal(d.arrivals.length, 1, "held back");
  assert.ok(d.director.stats.holds > 0);
  crowd = [];
  d.step(5);
  assert.equal(d.arrivals.length, 4, "the rest of the wave once the lawn clears");
  crowd = [{ row: 0 }, { row: 1 }, { row: 2 }];
  d.step(40);
  assert.equal(d.arrivals.length, 8, "a big wave ignores the limit");
  assert.ok(d.director.finished);
});

test("a refused arrival is retried, never skipped", () => {
  let refuse = true;
  const level = LEVELS[0]!;
  const d = directed(1, { refuse: () => refuse });
  d.director.start(level);
  d.step(level.prep + 3);
  assert.equal(d.arrivals.length, 0);
  assert.ok(d.director.stats.laneWaits > 0);
  refuse = false;
  d.step(1200);
  assert.equal(d.arrivals.length, levelEnemyCount(level));
});

test("the director's clock only moves when it is updated (pausing freezes it)", () => {
  const level = LEVELS[1]!;
  const d = directed(4);
  const group = new SystemGroup();
  group.add(d.director);
  d.director.start(level);
  group.advance(10);
  const prep = d.director.prepLeft;
  group.paused = true;
  for (let i = 0; i < 600; i++) group.update(1 / 30); // 20 s paused
  assert.equal(d.director.prepLeft, prep);
  assert.ok(Math.abs(group.elapsed - 10) < 1e-6, "the group's clock stood still too");
  group.paused = false;
  group.update(0.5);
  assert.ok(Math.abs(d.director.prepLeft - (prep - 0.5)) < 1e-9);
});

test("progress, wave number, flags, halt and reset", () => {
  const level = LEVELS[3]!;
  const d = directed(8);
  assert.deepEqual(d.director.flags, []);
  d.director.start(level);
  const flags = d.director.flags;
  assert.equal(flags.length, level.waves.filter((w) => w.big).length);
  for (let i = 1; i < flags.length; i++) assert.ok(flags[i]! > flags[i - 1]!);
  assert.ok(flags.every((f) => f > 0 && f < 1));
  assert.equal(d.director.wave, 0);
  assert.equal(d.director.waves, level.waves.length);
  d.step(level.prep + 0.1);
  assert.equal(d.director.wave, 1);
  assert.ok(d.director.progress > 0);
  // Debug "hurry" cuts a calm spell short.
  for (let i = 0; i < 2000 && d.director.state !== "calm"; i++) d.step(0.05);
  assert.equal(d.director.state, "calm");
  d.director.hurry();
  d.step(0.05);
  const state: string = d.director.state; // read afresh: the assertion above narrowed the getter's type
  assert.ok(state === "arriving" || state === "warning", state);
  d.director.halt();
  assert.ok(d.director.finished);
  const frozen = d.arrivals.length;
  d.step(60);
  assert.equal(d.arrivals.length, frozen, "halted: no more arrivals");
  d.director.reset();
  assert.equal(d.director.state, "idle");
  assert.equal(d.director.progress, 0);
  assert.equal(d.director.enemiesTotal, 0);
});

test("the same seed gives the same arrivals", () => {
  const level = LEVELS[2]!;
  const a = directed(21);
  const b = directed(21);
  a.director.start(level);
  b.director.start(level);
  a.step(600);
  b.step(600);
  assert.deepEqual(
    a.arrivals.map((x) => x.row),
    b.arrivals.map((x) => x.row),
  );
});

// ---------------------------------------------------------------------------
// Saved progress
// ---------------------------------------------------------------------------

const IDS = LEVELS.map((l) => l.id);

test("a fresh save opens only level 1", () => {
  const store = new ProgressStore(IDS, memoryStorage());
  assert.deepEqual(
    IDS.map((id) => store.isUnlocked(id)),
    [true, false, false, false, false],
  );
  assert.equal(store.completedCount, 0);
  assert.equal(store.totalStars, 0);
  assert.equal(store.highestUnlocked, "level-1");
  assert.equal(store.isUnlocked("level-99"), false);
});

test("winning a level opens the next one and remembers the best flowers", () => {
  const storage = memoryStorage();
  const store = new ProgressStore(IDS, storage);
  store.recordPlay("level-1");
  let outcome = store.recordWin("level-1", 2);
  assert.deepEqual(outcome, { firstClear: true, improved: true, unlocked: "level-2" });
  assert.ok(store.isUnlocked("level-2"));
  assert.ok(!store.isUnlocked("level-3"));
  outcome = store.recordWin("level-1", 1);
  assert.deepEqual(outcome, { firstClear: false, improved: false, unlocked: null });
  assert.equal(store.record("level-1").stars, 2, "the best result is kept");
  outcome = store.recordWin("level-1", 3);
  assert.deepEqual(outcome, { firstClear: false, improved: true, unlocked: null });
  assert.deepEqual(store.record("level-1"), { completed: true, stars: 3, wins: 3, plays: 1 });
  assert.equal(store.totalStars, 3);
  assert.equal(store.highestUnlocked, "level-2");
  // The last level opens nothing.
  store.unlockAll();
  assert.deepEqual(store.recordWin("level-5", 3).unlocked, null);
});

test("progress survives a reload, and a reset forgets it", () => {
  const storage = memoryStorage();
  const a = new ProgressStore(IDS, storage);
  a.recordWin("level-1", 3);
  a.recordWin("level-2", 1);
  assert.ok(storage.data.has(PROGRESS_KEY));
  const b = new ProgressStore(IDS, storage);
  assert.equal(b.record("level-2").stars, 1);
  assert.ok(b.isUnlocked("level-3"));
  assert.equal(b.completedCount, 2);
  b.reset();
  assert.ok(!storage.data.has(PROGRESS_KEY));
  assert.ok(!new ProgressStore(IDS, storage).isUnlocked("level-2"));
});

test("damaged or odd save data never breaks the game", () => {
  const cases = [
    "not json",
    "null",
    "[]",
    JSON.stringify({ version: 2, levels: { "level-1": { completed: true, stars: 3 } } }),
    JSON.stringify({ version: 1, levels: null }),
  ];
  for (const raw of cases) {
    const storage = memoryStorage();
    storage.setItem(PROGRESS_KEY, raw);
    const store = new ProgressStore(IDS, storage);
    assert.equal(store.completedCount, 0, raw);
    assert.ok(store.isUnlocked("level-1"));
  }
  // Values are cleaned up: flowers clamped, junk ignored, unknown levels dropped.
  const storage = memoryStorage();
  storage.setItem(
    PROGRESS_KEY,
    JSON.stringify({
      version: 1,
      levels: {
        "level-1": { completed: true, stars: 99, wins: -4, plays: "x" },
        "level-2": { completed: "yes", stars: 3 },
        "level-x": { completed: true, stars: 3 },
      },
    }),
  );
  const store = new ProgressStore(IDS, storage);
  assert.deepEqual(store.record("level-1"), { completed: true, stars: 3, wins: 0, plays: 0 });
  assert.deepEqual(store.record("level-2"), { completed: false, stars: 0, wins: 0, plays: 0 });
  assert.equal(store.totalStars, 3);
});

test("unavailable storage: progress still works for the session", () => {
  const broken = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  const store = new ProgressStore(IDS, broken);
  assert.doesNotThrow(() => store.recordWin("level-1", 3));
  assert.ok(store.isUnlocked("level-2"));
  assert.doesNotThrow(() => store.reset());
  const none = new ProgressStore(IDS, null);
  none.recordWin("level-1", 1);
  assert.ok(none.isUnlocked("level-2"));
});
