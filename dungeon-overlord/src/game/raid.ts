// Applying a finished raid to the persistent game: rewards, penalties, XP and wave progression.
import { SPECIES } from './data';
import type { Game } from './game';
import type { Resources } from './types';
import type { WavePlan } from './waves';
import type { RaidResult } from '../combat/sim';

export interface RaidSummary {
  won: boolean;
  wave: number;
  kind: WavePlan['kind'];
  gained: Resources;
  lost: Resources;
  breakdown: { label: string; res: Partial<Resources> }[];
  levelUps: { id: number; name: string; level: number }[];
  mvp: { id: number; name: string; dmg: number; kills: number } | null;
  kills: number;
  heroKills: number;
  eliteKills: number;
  time: number;
  coreHpFrac: number;
}

export function waveReward(wave: number, kind: WavePlan['kind']): Resources {
  const k = kind === 'hero' ? 2.5 : kind === 'elite' ? 1.5 : 1;
  return {
    gold: Math.round((40 + 12 * wave) * k),
    mana: Math.round((40 + 14 * wave) * k),
    crystal: Math.round((3 + Math.floor(wave / 2.5)) * k),
    soul: kind === 'hero' ? 10 + wave : kind === 'elite' ? 3 + Math.floor(wave / 5) : 0,
  };
}

export function applyRaid(game: Game, plan: WavePlan, r: RaidResult): RaidSummary {
  const s = game.s;
  const breakdown: RaidSummary['breakdown'] = [];
  const inc = game.income().total;
  const lost: Resources = { gold: 0, mana: 0, crystal: 0, soul: 0 };
  const before = { ...s.res };

  breakdown.push({ label: 'ทรัพย์สินจากนักผจญภัย', res: { gold: r.lootGold, soul: r.lootSoul } });
  if (r.won) {
    const wr = waveReward(plan.wave, plan.kind);
    breakdown.push({ label: plan.kind === 'hero' ? 'รางวัลปราบ Hero Party' : plan.kind === 'elite' ? 'รางวัล Wave ยอดฝีมือ' : 'รางวัลชัยชนะ', res: wr });
    breakdown.push({ label: 'ผลผลิตจากห้องต่าง ๆ', res: inc });
    game.gain({ gold: r.lootGold + wr.gold + inc.gold, mana: wr.mana + inc.mana, crystal: wr.crystal + inc.crystal, soul: r.lootSoul + wr.soul });
    s.wave++;
    s.bestWave = Math.max(s.bestWave, plan.wave);
    s.stats.wins++;
    s.retry = 0;
  } else {
    const half = { gold: Math.round(inc.gold * 0.5), mana: Math.round(inc.mana * 0.5), crystal: Math.round(inc.crystal * 0.5) };
    breakdown.push({ label: 'ผลผลิต (ครึ่งหนึ่ง)', res: half });
    lost.gold = Math.round(s.res.gold * 0.15);
    lost.mana = Math.round(s.res.mana * 0.15);
    s.res.gold -= lost.gold;
    s.res.mana -= lost.mana;
    game.gain({ gold: r.lootGold + half.gold, mana: half.mana, crystal: half.crystal, soul: r.lootSoul });
    s.stats.losses++;
    s.retry = Math.min(4, (s.retry ?? 0) + 1);
  }
  s.stats.kills += r.kills;
  s.stats.heroesSlain += r.heroKills;
  s.lastResult = { wave: plan.wave, won: r.won };

  const levelUps: RaidSummary['levelUps'] = [];
  for (const [id, xp] of r.xp) {
    const m = game.monster(id);
    if (!m) continue;
    const g = game.addXp(m, xp);
    if (g > 0) levelUps.push({ id, name: SPECIES[m.species].name, level: m.level });
  }
  for (const [id, k] of r.killsBy) { const m = game.monster(id); if (m) m.kills += k; }

  let mvp: RaidSummary['mvp'] = null;
  for (const [id, dmg] of r.dmgBy) {
    const m = game.monster(id);
    if (m && (!mvp || dmg > mvp.dmg)) mvp = { id, name: SPECIES[m.species].name, dmg: Math.round(dmg), kills: r.killsBy.get(id) ?? 0 };
  }

  const gained: Resources = {
    gold: Math.max(0, s.res.gold - before.gold + lost.gold),
    mana: Math.max(0, s.res.mana - before.mana + lost.mana),
    crystal: s.res.crystal - before.crystal,
    soul: s.res.soul - before.soul,
  };
  game.checkTutorial();
  game.emit('all');
  return {
    won: r.won, wave: plan.wave, kind: plan.kind, gained, lost, breakdown, levelUps, mvp,
    kills: r.kills, heroKills: r.heroKills, eliteKills: r.eliteKills, time: r.time, coreHpFrac: r.coreHpFrac,
  };
}
