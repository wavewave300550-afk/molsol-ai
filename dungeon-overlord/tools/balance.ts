// Headless balance test: a greedy bot plays the real game logic and combat simulation.
declare const process: { argv: string[]; env: Record<string, string | undefined> };
// Build & run:  npx esbuild tools/balance.ts --bundle --platform=node --format=esm --outfile=/tmp/balance.mjs && node /tmp/balance.mjs [waves] [seed] [skill]
import { Game, newGameState } from '../src/game/game';
import { BUILD_ROOMS, CORE_LEVELS, RARITY, RESEARCH, ROOMS, SPECIES, SPECIES_LIST, TRAPS, TRAP_LIST, rarityAllowed } from '../src/game/data';
import { generateWave } from '../src/game/waves';
import { applyRaid } from '../src/game/raid';
import { Sim } from '../src/combat/sim';
import { raidPath, roomAt, boundsFor, isOpenTile } from '../src/game/grid';
import type { RoomType, SpeciesId, TrapType } from '../src/game/types';

const maxWaves = Number(process.argv[2] ?? 40);
const seed = Number(process.argv[3] ?? 12345);
/** 0..1: how well the bot spends (1 = efficient) */
const skill = Number(process.argv[4] ?? 1);

const g = new Game(newGameState(seed));

function placeRoomAnywhere(t: RoomType): boolean {
  const b = boundsFor(g.s.coreLevel);
  const path = new Set(raidPath(g.s).map((p) => p.x + ',' + p.y));
  let best: { x: number; y: number; rot: number; score: number } | null = null;
  for (let rot = 0; rot < (t === 'trapcorridor' ? 2 : 1); rot++) {
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      const c = g.checkRoom(t, x, y, rot);
      if (!c.ok) continue;
      const fp = g.roomFootprint(t, rot);
      let onPath = 0;
      for (let yy = y; yy < y + fp.h; yy++) for (let xx = x; xx < x + fp.w; xx++) if (path.has(xx + ',' + yy)) onPath++;
      const wantPath = t === 'guardian' || t === 'boss' || t === 'trapcorridor';
      const score = (c.dig ?? 0) * 2 + (wantPath ? -onPath * 5 : onPath * 3) + Math.random();
      if (!best || score < best.score) best = { x, y, rot, score };
    }
  }
  if (!best) return false;
  return g.placeRoom(t, best.x, best.y, best.rot).ok;
}

function deployAll(): void {
  const path = raidPath(g.s).reverse(); // from the core backwards
  const free = path.filter((p) => !g.s.monsters.some((m) => m.post && m.post.x === p.x && m.post.y === p.y) && !roomAt(g.s, p.x, p.y)?.type?.startsWith('core'));
  // prefer guardian room tiles
  const guard = g.s.rooms.filter((r) => r.type === 'guardian').flatMap((r) => {
    const t: { x: number; y: number }[] = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) t.push({ x, y });
    return t;
  });
  const spots = [...guard, ...free.slice(2)];
  const idle = g.s.monsters.filter((m) => !m.post).sort((a, b) => g.power(b) - g.power(a));
  for (const m of idle) {
    while (spots.length) {
      const p = spots.shift()!;
      if (g.deploy(m.id, p.x, p.y).ok) break;
    }
  }
}

function prep(): void {
  const cc0 = g.coreUpgradeCost();
  if (cc0 && g.canAfford(cc0)) g.upgradeCore();
  const saving = !!cc0 && g.s.res.soul >= (cc0.soul ?? 0) * 0.8;
  const want: RoomType[] = ['summoning', 'treasury', 'manachamber', 'crystalmine', 'library', 'training', 'workshop', 'guardian', 'evolution', 'boss', 'treasury', 'manachamber', 'crystalmine', 'guardian'];
  for (const t of want) {
    if (ROOMS[t].unlock > g.s.coreLevel) continue;
    if (g.roomsOf(t).length >= g.roomMaxCount(t)) continue;
    const have = g.roomsOf(t).length;
    if (have >= 1 && ['treasury', 'manachamber', 'crystalmine', 'guardian'].includes(t) && g.s.wave < 6 * have) continue;
    const essential = ['summoning', 'training', 'library', 'evolution', 'boss'].includes(t) && have === 0;
    if (saving && !essential) continue;
    if (g.canAfford(g.roomCost(t))) placeRoomAnywhere(t);
  }
  // core
  const cc = g.coreUpgradeCost();
  if (cc && g.canAfford(cc)) g.upgradeCore();
  // research (cheap branches first)
  const order = ['m1', 'p1', 'c1', 'm2', 'p2', 't1', 'c2', 'd2', 'i3', 'm3', 'p3', 't2', 'd1', 'm4', 'c4', 'i1', 't4', 'd3', 'p4', 'm5', 'd4', 'c3', 'c5', 'p5', 't5', 'd5', 't3', 'i2', 'i4', 'i5'];
  for (const id of order) {
    const rc = RESEARCH.find((r) => r.id === id)!.cost;
    const left = { ...g.s.res };
    for (const k of Object.keys(rc) as (keyof typeof left)[]) left[k] -= rc[k] ?? 0;
    const keep = saving && cc ? left.crystal < (cc.crystal ?? 0) : false;
    if (!keep && g.researchState(id) === 'available' && g.canAfford(rc)) g.doResearch(id);
  }
  // summon: best rarity affordable while under deploy cap
  const cap = g.deployCap() + (g.roomsOf('boss').length);
  let guard = 0;
  while (g.s.monsters.length < cap && guard++ < 20) {
    const options = SPECIES_LIST.filter((sp) => rarityAllowed(SPECIES[sp].rarity, g.s.coreLevel) && g.checkSummon(sp).ok)
      .sort((a, b) => RARITY[SPECIES[b].rarity].order - RARITY[SPECIES[a].rarity].order || Math.random() - 0.5);
    if (!options.length) break;
    if (saving && cc0 && (g.summonCost(options[0]).crystal ?? 0) > 0 && g.s.res.crystal - (g.summonCost(options[0]).crystal ?? 0) < (cc0.crystal ?? 0)) break;
    // keep some mana for levels when choosing between rarities
    g.summon(options[Math.random() < skill ? 0 : options.length - 1]);
  }
  // replace weakest common when we can afford much better and roster is full
  // boss
  const boss = g.roomsOf('boss')[0];
  if (boss && !g.s.monsters.some((m) => m.boss === boss.id)) {
    const best = g.s.monsters.filter((m) => g.canBeBoss(m)).sort((a, b) => g.power(b) - g.power(a))[0];
    if (best) g.assignBoss(best.id, boss.id);
  }
  deployAll();
  // evolve
  for (const m of g.s.monsters) if (!saving || (g.evolveReq(m)?.cost.crystal ?? 0) + (cc0?.crystal ?? 0) <= g.s.res.crystal) g.evolve(m.id);
  // upgrade rooms (economy first)
  for (const t of ['treasury', 'manachamber', 'crystalmine', 'training', 'library', 'summoning', 'workshop', 'guardian', 'evolution', 'boss'] as RoomType[]) {
    for (const r of g.roomsOf(t)) if ((!saving || (t === 'treasury' && cc0 && g.caps().gold < (cc0.gold ?? 0))) && g.canAfford(g.roomUpgradeCost(r)) && Math.random() < 0.7) g.upgradeRoom(r.id);
  }
  // traps along the path
  const path = raidPath(g.s);
  const traps: TrapType[] = TRAP_LIST.filter((t) => TRAPS[t].unlock <= g.s.coreLevel && t !== 'healing');
  for (let i = 2; i < path.length - 2 && g.s.traps.length < g.trapCap(); i += 1) {
    const p = path[i];
    const t = traps[(i / 2) % traps.length | 0];
    if (g.canAfford(g.trapCost(t))) g.placeTrap(t, p.x, p.y);
  }
  for (const tr of g.s.traps) if (!saving && g.canAfford(g.trapUpgradeCost(tr)) && Math.random() < 0.5) g.upgradeTrap(tr.id);
  // spend remaining mana on levels (weakest first), keep a little
  for (let k = 0; k < 60; k++) {
    const ms = g.s.monsters.filter((m) => m.level < g.levelCap(m.species)).sort((a, b) => a.level - b.level);
    const m = ms[0];
    if (!m || !g.canAfford(g.levelUpCost(m))) break;
    if (saving && cc0 && g.s.res.gold - (g.levelUpCost(m).gold ?? 0) < (cc0.gold ?? 0) && g.s.wave % 3 !== 0) break;
    g.levelUp(m.id);
  }
  for (const m of g.s.monsters) { g.skillUpgrade(m.id); for (const t of ['vit', 'pow', 'grd'] as const) if (Math.random() < 0.3) g.statUpgrade(m.id, t); }
  if (Math.random() < 0.5) {
    const ch = g.coreUpgradeCost();
    if (ch && g.canAfford(ch)) g.upgradeCore();
  }
}

let losses = 0;
let streak = 0;
console.log('wave kind   res  time  core%  kills  mons avgLv deploy traps core  gold  mana  cryst soul  research');
const t0 = Date.now();
for (let i = 0; i < maxWaves * 2; i++) {
  prep();
  const plan = generateWave(g.s);
  const sim = new Sim(g, plan);
  let steps = 0;
  while (!sim.over && steps < 30 * 400) { sim.step(Sim.DT); steps++; }
  const r = sim.result!;
  if (process.env.DUMP === String(plan.wave) || (process.env.DUMP === 'stall' && r.time >= 150)) {
    for (const u of sim.units) console.log(`  ${u.side ? 'ADV' : 'MON'} ${String(u.name).padEnd(18)} L${u.level} ${u.alive ? 'alive' : 'dead '} hp ${Math.round(u.hp)}/${u.maxHp} patk ${u.st.patk} matk ${u.st.matk} pdef ${u.st.pdef} mres ${u.st.mres} dmg ${Math.round(u.dmgDone)} kills ${u.kills} @${u.x.toFixed(1)},${u.y.toFixed(1)} act ${u.act?.kind ?? '-'} tgt ${u.target?.name ?? '-'} door ${u.door ? 'Y' : '-'} disarm ${u.disarm ? 'Y' : '-'} st ${u.statuses.map((q) => q.type).join('/')} spd ${u.speedNow.toFixed(2)} post ${u.post ? u.post.x + ',' + u.post.y : '-'}`);
  }
  const sum = applyRaid(g, plan, r);
  const ms = g.s.monsters;
  const avg = ms.reduce((a, m) => a + m.level, 0) / Math.max(1, ms.length);
  console.log(
    `${String(plan.wave).padStart(4)} ${plan.kind.padEnd(6)} ${r.won ? 'WIN ' : 'LOSE'} ${r.time.toFixed(0).padStart(4)}s ${(r.coreHpFrac * 100).toFixed(0).padStart(4)}% ${String(r.kills).padStart(3)}/${String(plan.count).padEnd(3)} ${String(ms.length).padStart(4)} ${avg.toFixed(1).padStart(5)} ${String(g.deployed().length).padStart(6)} ${String(g.s.traps.length).padStart(5)} ${String(g.s.coreLevel).padStart(4)} ${String(Math.round(g.s.res.gold)).padStart(5)} ${String(Math.round(g.s.res.mana)).padStart(5)} ${String(g.s.res.crystal).padStart(6)} ${String(g.s.res.soul).padStart(4)}  ${g.s.research.length}`,
  );
  if (process.env.CORE) console.log('   core cost', JSON.stringify(g.coreUpgradeCost()), 'caps', JSON.stringify(g.caps()), 'rooms', g.s.rooms.map((r) => r.type + r.level).join(' '));
  if (!sum.won) { losses++; streak++; } else streak = 0;
  if (streak >= Number(process.env.RETRIES ?? 3) || g.s.wave > maxWaves) break;
}
console.log(`losses: ${losses}, reached wave ${g.s.wave}, best ${g.s.bestWave}, ${(Date.now() - t0) / 1000}s`);
const roster = g.s.monsters.map((m) => `${SPECIES[m.species].name} L${m.level}${'*'.repeat(m.tier)}${m.boss !== null ? '(B)' : ''}`).join(', ');
console.log('roster:', roster);
console.log('rooms:', g.s.rooms.map((r) => `${r.type}${r.level}`).join(' '));
void BUILD_ROOMS; void CORE_LEVELS; void isOpenTile;
