import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameEvents } from "../src/core/events.ts";
import { DEFEAT_BEAT, flowersFor, VICTORY_BEAT } from "../src/game/LevelSession.ts";
import type { LevelDefinition, WaveDefinition } from "../src/levels/types.ts";
import { createTestGame, type TestGame } from "./support/autoplay.ts";

const wave = (count: number, delay = 0, big = false, spacing: [number, number] = [3, 3]): WaveDefinition => ({
  delay,
  enemies: [{ species: "wanderer", count }],
  spacing,
  big,
});

const tiny = (id: string, number: number, waves: WaveDefinition[], extra: Partial<LevelDefinition> = {}): LevelDefinition => ({
  id,
  number,
  name: `Test ${number}`,
  tagline: "A test garden.",
  startingEnergy: 300,
  sky: { interval: 4, firstDelay: 1 },
  prep: 2,
  maxAlive: 10,
  theme: ["#ffffff", "#000000"],
  scene: "morning",
  waves,
  ...extra,
});

/** Two quick levels: one zombie; then two waves of two. */
const LEVELS: LevelDefinition[] = [tiny("t-1", 1, [wave(1)]), tiny("t-2", 2, [wave(2), wave(2, 40, true)])];

function game(seed = 1): TestGame & { log: { type: keyof GameEvents; data: unknown; t: number }[] } {
  const g = createTestGame({ seed, levels: LEVELS });
  const log: { type: keyof GameEvents; data: unknown; t: number }[] = [];
  for (const type of ["session:state", "level:started", "level:ending", "level:won", "level:lost", "wave:started", "wave:incoming"] as const) {
    g.events.on(type, (data: unknown) => log.push({ type, data, t: g.field.time }));
  }
  return Object.assign(g, { log });
}

/** A Seed Blaster in every row (planted for free, straight from the plant system). */
function guardEveryRow(g: TestGame, col = 2): void {
  for (let row = 0; row < 5; row++) assert.ok(g.field.plants.plant("seed-blaster", { row, col }, { animate: false }).ok);
}

const stepUntil = (g: TestGame, done: () => boolean, limit = 300, dt = 1 / 30) => {
  for (let t = 0; t < limit && !done(); t += dt) g.step(dt, dt);
  assert.ok(done(), "condition reached in time");
};

test("the game opens on the level select with a quiet, empty garden", () => {
  const g = game();
  assert.equal(g.session.state, "menu");
  assert.equal(g.session.level, null);
  assert.equal(g.field.group.paused, true);
  assert.equal(g.input, false);
  assert.equal(g.field.director.state, "idle");
  g.step(10);
  assert.equal(g.field.time, 0, "nothing runs on the menu");
  assert.equal(g.field.buds.buds.length, 0);
  assert.equal(g.field.enemies.sinkAtHouse, true);
});

test("locked levels can't be started; level 1 can", () => {
  const g = game();
  assert.equal(g.session.start("t-2"), false);
  assert.equal(g.session.start("nope"), false);
  assert.equal(g.session.state, "menu");
  assert.equal(g.session.start("t-1"), true);
  assert.equal(g.session.state, "playing");
  assert.equal(g.session.level?.id, "t-1");
  assert.equal(g.input, true);
  assert.equal(g.field.group.paused, false);
  assert.equal(g.field.bank.balance, 300, "the level's starting energy");
  assert.equal(g.field.director.state, "prep");
  assert.equal(g.field.enemies.sinkAtHouse, false, "in a level, reaching the house means defeat");
  assert.equal(g.progress.record("t-1").plays, 1);
  assert.deepEqual(
    g.log.map((e) => e.type),
    ["session:state", "level:started"],
  );
});

test("victory comes only once every scheduled zombie has arrived and fallen", () => {
  const g = game();
  g.progress.unlockAll();
  g.session.start("t-2");
  guardEveryRow(g);
  // The first wave's two zombies go down; the second wave hasn't come yet.
  stepUntil(g, () => g.field.combat.stats.enemiesDefeated === 2 && g.field.activeEnemies() === 0);
  assert.equal(g.session.state, "playing");
  assert.ok(!g.field.director.finished, "more scheduled");
  assert.ok(!g.log.some((e) => e.type === "level:ending"));
  // Then the big second wave arrives and falls too.
  stepUntil(g, () => g.log.some((e) => e.type === "level:ending"));
  assert.equal(g.field.combat.stats.enemiesDefeated, 4);
  assert.ok(g.field.director.finished);
  const ending = g.log.find((e) => e.type === "level:ending")!;
  assert.deepEqual(ending.data, { levelId: "t-2", result: "won", row: null });
  // Saved at once, before the result screen.
  assert.equal(g.progress.record("t-2").completed, true);
  assert.equal(g.input, false, "no planting during the celebration");
  assert.equal(g.session.pause(), false, "no pausing during the celebration either");
  g.step(VICTORY_BEAT - 0.2);
  assert.equal(g.session.state, "playing");
  g.step(0.4);
  assert.equal(g.session.state, "won");
  assert.equal(g.field.group.paused, true);
  const won = g.log.find((e) => e.type === "level:won")!.data as GameEvents["level:won"];
  assert.equal(won.levelId, "t-2");
  assert.equal(won.stars, 3);
  assert.equal(won.plantsLost, 0);
  assert.equal(won.defeated, 4);
  assert.equal(won.firstClear, true);
  assert.equal(won.unlocked, null, "the last level opens nothing");
  assert.ok(won.time > 10 && won.time < 120);
  assert.deepEqual(g.session.result, won);
  // A big wave was announced before it came.
  assert.ok(g.log.some((e) => e.type === "wave:incoming"));
});

test("a zombie reaching the house loses the level", () => {
  const g = game();
  g.session.start("t-1");
  stepUntil(g, () => g.log.some((e) => e.type === "level:ending"), 200);
  const ending = g.log.find((e) => e.type === "level:ending")!.data as GameEvents["level:ending"];
  assert.equal(ending.result, "lost");
  assert.equal(typeof ending.row, "number");
  assert.equal(g.input, false);
  assert.ok(g.field.director.finished, "no more arrivals once the level is lost");
  // The zombie keeps going for the door during the short beat.
  const zombie = g.field.enemies.enemies[0]!;
  const x = zombie.x;
  g.step(DEFEAT_BEAT / 2);
  assert.ok(zombie.x < x, "still shambling on");
  assert.equal(g.session.state, "playing");
  g.step(DEFEAT_BEAT);
  assert.equal(g.session.state, "lost");
  assert.equal(g.field.group.paused, true);
  assert.ok(g.log.some((e) => e.type === "level:lost"));
  assert.equal(g.progress.record("t-1").completed, false);
  assert.equal(g.progress.isUnlocked("t-2"), false);
});

test("pausing freezes the whole battle; resuming carries on exactly", () => {
  const g = game();
  g.session.start("t-1");
  guardEveryRow(g, 1);
  assert.ok(g.field.shop.buy("lantern-bloom", { row: 2, col: 0 }).ok);
  // Run until a seed is in flight and the zombie is walking.
  stepUntil(g, () => g.field.projectiles.projectiles.length > 0);
  const snapshot = () => ({
    time: g.field.time,
    elapsed: g.field.group.elapsed,
    arrived: g.field.director.enemiesArrived,
    zombies: g.field.enemies.enemies.map((e) => [e.x, e.health.current]),
    seeds: g.field.projectiles.projectiles.map((p) => p.position.toArray()),
    buds: g.field.buds.buds.map((b) => [b.state, ...b.position.toArray()]),
    nextBud: g.field.buds.nextSpawnIn,
    balance: g.field.bank.balance,
    lanternCooldown: g.field.shop.status("lantern-bloom").cooldownLeft,
    lanternCycle: g.field.production.timeToRelease(g.field.plants.at({ row: 2, col: 0 })!),
  });
  const before = snapshot();
  assert.ok(before.lanternCooldown > 0 && before.zombies.length === 1);
  assert.equal(g.session.pause(), true);
  assert.equal(g.session.state, "paused");
  assert.equal(g.input, false);
  g.step(45);
  assert.deepEqual(snapshot(), before, "nothing moved while paused");
  assert.equal(g.session.pause(), false, "already paused");
  assert.equal(g.session.resume(), true);
  assert.equal(g.input, true);
  g.step(0.5);
  const after = snapshot();
  assert.ok(Math.abs(after.time - before.time - 0.5) < 1e-6);
  assert.ok(Math.abs(after.lanternCooldown - Math.max(0, before.lanternCooldown - 0.5)) < 1e-6);
  assert.equal(g.session.togglePause(), true);
  assert.equal(g.session.state, "paused");
  assert.equal(g.session.togglePause(), true);
  assert.equal(g.session.state, "playing");
});

test("restarting, changing level and going to the menu reset everything", () => {
  const g = game();
  g.session.start("t-1");
  guardEveryRow(g, 1);
  assert.ok(g.field.shop.buy("lantern-bloom", { row: 2, col: 0 }).ok);
  stepUntil(g, () => g.field.projectiles.projectiles.length > 0 && g.field.buds.buds.length > 0);
  assert.ok(g.field.plants.plants.length > 0 && g.field.enemies.enemies.length > 0);
  assert.ok(g.field.bank.balance !== 300);
  const fresh = (label: string) => {
    assert.equal(g.field.plants.plants.length, 0, `${label}: plants`);
    assert.equal(g.grid.tiles.filter((t) => g.grid.get(t)).length, 0, `${label}: grid`);
    assert.equal(g.field.enemies.enemies.length, 0, `${label}: enemies`);
    assert.equal(g.field.projectiles.projectiles.length, 0, `${label}: seeds`);
    assert.equal(g.field.buds.buds.length, 0, `${label}: buds`);
    assert.equal(g.field.shop.status("lantern-bloom").cooldownLeft, 0, `${label}: cards ready`);
    assert.equal(g.field.time, 0, `${label}: clock`);
    assert.deepEqual(g.field.stats(), { plantsLost: 0, defeated: 0, gathered: 0 }, `${label}: totals`);
    assert.equal(g.field.director.enemiesArrived, 0, `${label}: arrivals`);
  };
  assert.equal(g.session.restart(), true);
  fresh("restart");
  assert.equal(g.field.bank.balance, 300);
  assert.equal(g.field.director.state, "prep");
  assert.equal(g.session.state, "playing");
  // The same again from the pause menu.
  g.step(5);
  g.session.pause();
  assert.equal(g.session.restart(), true);
  fresh("restart from pause");
  assert.equal(g.session.state, "playing");
  assert.equal(g.field.group.paused, false);
  // Back to the menu.
  g.step(5);
  g.session.toMenu();
  fresh("menu");
  assert.equal(g.session.state, "menu");
  assert.equal(g.field.group.paused, true);
  assert.equal(g.input, false);
  assert.equal(g.field.director.state, "idle");
  assert.equal(g.progress.record("t-1").plays, 3);
});

test("after a win, the next level is open and Next starts it fresh", () => {
  const g = game();
  g.session.start("t-1");
  guardEveryRow(g);
  stepUntil(g, () => g.session.state === "won");
  const won = g.session.result!;
  assert.equal(won.unlocked, "t-2");
  assert.equal(won.firstClear, true);
  assert.equal(g.session.nextLevel?.id, "t-2");
  assert.equal(g.session.next(), true);
  assert.equal(g.session.level?.id, "t-2");
  assert.equal(g.session.state, "playing");
  assert.equal(g.field.plants.plants.length, 0);
  assert.equal(g.session.result, null);
  // Winning t-1 again is no "first clear".
  g.session.toMenu();
  g.session.start("t-1");
  guardEveryRow(g);
  stepUntil(g, () => g.session.state === "won");
  assert.equal(g.session.result!.firstClear, false);
  assert.equal(g.session.result!.unlocked, null);
  assert.equal(g.progress.record("t-1").wins, 2);
});

test("debug shortcuts win or lose on the spot", () => {
  const g = game();
  g.session.start("t-1");
  g.step(1);
  g.session.forceWin();
  g.step(VICTORY_BEAT + 0.1);
  assert.equal(g.session.state, "won");
  g.session.start("t-1");
  g.session.forceLose();
  g.step(DEFEAT_BEAT + 0.1);
  assert.equal(g.session.state, "lost");
  // Neither does anything off the battlefield.
  g.session.toMenu();
  g.session.forceWin();
  g.session.forceLose();
  g.step(5);
  assert.equal(g.session.state, "menu");
});

test("flowers: three for a flawless win, two for losing at most two plants, else one", () => {
  assert.equal(flowersFor(0), 3);
  assert.equal(flowersFor(1), 2);
  assert.equal(flowersFor(2), 2);
  assert.equal(flowersFor(3), 1);
  assert.equal(flowersFor(12), 1);
});
