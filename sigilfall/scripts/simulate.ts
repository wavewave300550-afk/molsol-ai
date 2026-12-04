/**
 * Balance simulation: win rates per stage at different level offsets and a
 * simulated story playthrough. Run: npm run sim
 */
import { simulate } from '../src/battle/engine';
import { ALL_STAGES, stageEnemies } from '../src/data/campaign';
import { stageExp, expToNext } from '../src/data/balance';
import { towerFloor } from '../src/data/tower';

const starter = ['aldric', 'kaito', 'lucien', 'fenrik', 'yuren'];
const teams = [starter, ['borghan', 'pyrrhos', 'lucien', 'morvain', 'aster'], ['aldric', 'renji', 'zareth', 'auriel', 'mordecai']];

function winRate(team: string[], level: number, waves: ReturnType<typeof stageEnemies>, n = 40) {
  let w = 0, turns = 0;
  for (let s = 0; s < n; s++) {
    const r = simulate({ heroes: team.map((heroId, slot) => ({ heroId, slot, level: Math.max(1, level), stars: 0 })), waves, seed: 1000 + s * 31 });
    if (r.outcome === 'win') w++;
    turns += r.turns;
  }
  return { wr: w / n, turns: Math.round(turns / n) };
}

console.log('stage   rec | -4     -2     +0     +3   | turns@rec | alt teams @rec');
for (const st of ALL_STAGES) {
  const waves = stageEnemies(st);
  const cols = [-4, -2, 0, 3].map((d) => winRate(starter, st.recLevel + d, waves));
  const alt = teams.slice(1).map((t) => winRate(t, st.recLevel, waves, 20).wr);
  console.log(`${st.id.padEnd(5)} ${String(st.recLevel).padStart(4)} | ${cols.map((c) => (c.wr * 100).toFixed(0).padStart(4) + '% ').join(' ')}| ${String(cols[2].turns).padStart(5)}     | ${alt.map((a) => (a * 100).toFixed(0) + '%').join(' ')}`);
}

// playthrough: clear in order, farming the previous stage on a loss
let level = 1, exp = 0, replays = 0;
const add = (e: number) => { exp += e; while (exp >= expToNext(level) && level < 60) { exp -= expToNext(level); level++; } };
const log: string[] = [];
for (let i = 0; i < ALL_STAGES.length; i++) {
  const st = ALL_STAGES[i];
  let tries = 0;
  for (;;) {
    const r = simulate({ heroes: starter.map((heroId, slot) => ({ heroId, slot, level, stars: 0 })), waves: stageEnemies(st), seed: 77 + tries * 13 + i });
    tries++;
    if (r.outcome === 'win') { add(stageExp(st.recLevel, true)); break; }
    const farm = ALL_STAGES[Math.max(0, i - 1)];
    add(stageExp(farm.recLevel, false));
    replays++;
    if (tries > 200) break;
  }
  log.push(`${st.id}:L${level}${tries > 1 ? `(x${tries})` : ''}`);
}
console.log('\nplaythrough:', log.join(' '));
console.log('total replays needed:', replays, 'final level', level);

console.log('\ntower (starter team at level L):');
for (const L of [10, 20, 30, 40, 50, 60]) {
  let floor = 1;
  while (floor <= 100) {
    const f = towerFloor(floor);
    const r = winRate(starter, L, f.waves, 8);
    if (r.wr < 0.5) break;
    floor++;
  }
  console.log(`  L${L}: reaches floor ~${floor - 1}`);
}
