/**
 * Balance report: plays every level with simulated players of different
 * skill (see tests/support/autoplay.ts) over several random seeds, and prints
 * how it went. Run with `npm run balance` (options: --seeds=N, --level=level-3,
 * --profiles=lazy,casual,good).
 */
import { LEVELS } from "../src/levels/levels.ts";
import { autoplay, createTestGame, PROFILES, type BotProfile, type PlayResult } from "../tests/support/autoplay.ts";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const seeds = Number(arg("seeds") ?? 3);
const levels = LEVELS.filter((l) => !arg("level") || l.id === arg("level"));
const profiles = (arg("profiles") ?? "lazy,casual,good").split(",").map((n) => (PROFILES as Record<string, BotProfile>)[n]!);

const pad = (v: unknown, n: number) => String(v).padEnd(n);
console.log(
  [pad("level", 9), pad("player", 7), pad("wins", 6), pad("flowers", 8), pad("lost", 6), pad("closest", 8), pad("time", 6), pad("peak", 5), pad("gap", 5), pad("laneGap", 8), "per row"].join(" "),
);
for (const level of levels) {
  for (const profile of profiles) {
    const runs: PlayResult[] = [];
    const started = performance.now();
    for (let seed = 1; seed <= seeds; seed++) {
      const game = createTestGame({ seed });
      // As the campaign reaches it: earlier levels won, so the plants they award are in hand.
      for (const earlier of LEVELS.slice(0, LEVELS.indexOf(level))) game.progress.recordWin(earlier.id, 3);
      runs.push(autoplay(game, level, profile, seed));
    }
    const wins = runs.filter((r) => r.outcome === "won");
    const avg = (f: (r: PlayResult) => number, list = runs) => (list.length ? list.reduce((s, r) => s + f(r), 0) / list.length : 0);
    console.log(
      [
        pad(level.id, 9),
        pad(profile.name, 7),
        pad(`${wins.length}/${runs.length}`, 6),
        pad(avg((r) => r.flowers, wins).toFixed(1), 8),
        pad(avg((r) => r.plantsLost).toFixed(1), 6),
        pad(Math.min(...runs.map((r) => r.closest)).toFixed(1), 8),
        pad(avg((r) => r.time).toFixed(0), 6),
        pad(Math.max(...runs.map((r) => r.peakAlive)), 5),
        pad(Math.min(...runs.map((r) => r.minGap)).toFixed(1), 5),
        pad(Math.min(...runs.map((r) => r.minLaneGap)).toFixed(1), 8),
        runs.map((r) => r.arrivalsPerRow.join("/")).join(" "),
        `(${((performance.now() - started) / 1000).toFixed(1)}s)`,
        runs.map((r) => r.outcome[0]).join(""),
      ].join(" "),
    );
  }
}
