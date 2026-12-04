import assert from "node:assert/strict";
import { test } from "node:test";
import { LANE_GAP_BIG, MIN_GAP } from "../src/levels/WaveDirector.ts";
import { LEVELS } from "../src/levels/levels.ts";
import { autoplay, createTestGame, PROFILES, type BotProfile, type PlayResult } from "./support/autoplay.ts";

/** Plays one level as the campaign reaches it: every earlier level won, so the plants they award are in hand. */
function play(levelIndex: number, profile: BotProfile, seed = 1): PlayResult {
  const game = createTestGame({ seed });
  for (const level of LEVELS.slice(0, levelIndex)) game.progress.recordWin(level.id, 3);
  return autoplay(game, LEVELS[levelIndex]!, profile, seed);
}

const summary = (r: PlayResult) =>
  `${r.level} ${r.profile}: ${r.outcome} in ${r.time.toFixed(0)} s, ${r.flowers} flowers, ${r.defeated} defeated, ${r.plantsLost} plants lost`;

test("a player who knows the game wins every level", () => {
  for (let i = 0; i < LEVELS.length; i++) {
    const r = play(i, PROFILES.good);
    console.log(summary(r));
    assert.equal(r.outcome, "won", summary(r));
    const total = LEVELS[i]!.waves.reduce((n, w) => n + w.enemies.reduce((m, g) => m + g.count, 0), 0);
    assert.equal(r.defeated, total, "every scheduled zombie came and was stopped");
    assert.ok(r.flowers >= 2, "and wins well");
  }
});

test("a first-time player gets through the opening levels", () => {
  for (const i of [0, 1]) {
    const r = play(i, PROFILES.casual);
    console.log(summary(r));
    assert.equal(r.outcome, "won", summary(r));
  }
});

test("the last level can't be won by barely trying", () => {
  const r = play(4, PROFILES.lazy);
  console.log(summary(r));
  assert.equal(r.outcome, "lost", summary(r));
});

test("in real play, arrivals stay fair: spaced out, and spread over every lane", () => {
  for (const i of [2, 4]) {
    const r = play(i, PROFILES.good, 3);
    const total = r.arrivalsPerRow.reduce((a, b) => a + b, 0);
    console.log(`${r.level}: lanes ${r.arrivalsPerRow.join("/")}, closest gaps ${r.minGap.toFixed(2)} s / ${r.minLaneGap.toFixed(2)} s in a lane, peak ${r.peakAlive} on the lawn`);
    assert.ok(r.minGap >= MIN_GAP - 1e-6, "never two at once");
    assert.ok(r.minLaneGap >= LANE_GAP_BIG - 1e-6, "never stacked in one lane");
    for (const n of r.arrivalsPerRow) assert.ok(n >= total * 0.1, `every lane gets its share (${r.arrivalsPerRow.join("/")})`);
  }
});
