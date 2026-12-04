/**
 * Spire of Ascension: an escalating challenge separate from the story. Floors are generated
 * deterministically from the floor number, so every player meets the same floor N.
 */
import { Rng } from '../core/rng';
import type { EnemyEntry } from '../battle/types';
import type { Race } from './races';
import { ENEMIES } from './enemies';

export const TOWER_FLOORS = 100;

export interface TowerFloor {
  floor: number;
  level: number;
  mult: number;
  boss: boolean;
  races: Race[];
  waves: EnemyEntry[][];
  reward: { starstone: number; gold: number; exp: number; scroll: number; prism: number };
}

const MOBS = ENEMIES.filter((e) => !e.isBoss);
const BOSSES = ENEMIES.filter((e) => e.isBoss);

export function towerFloor(floor: number): TowerFloor {
  const rng = new Rng(0x5eed + floor * 7919);
  const boss = floor % 10 === 0;
  const level = Math.min(80, 2 + Math.floor(floor * 0.62));
  const mult = 1 + floor * 0.01;
  // each floor draws on one or two races for a recognisable theme
  const racesPool = [...new Set(MOBS.map((m) => m.race))];
  const r1 = rng.pick(racesPool);
  const r2 = rng.chance(0.5) ? rng.pick(racesPool) : r1;
  const pool = MOBS.filter((m) => m.race === r1 || m.race === r2);
  const tanks = pool.filter((m) => m.role === 'Guardian' || m.role === 'Warrior');
  const count = Math.min(5, 3 + Math.floor(floor / 8) + (rng.chance(0.3) ? 1 : 0));
  const slots = count >= 5 ? [0, 1, 2, 3, 4] : count === 4 ? [0, 1, 2, 4] : [0, 1, 3];
  const wave: EnemyEntry[] = slots.map((slot) => ({
    enemyId: (slot < 2 && tanks.length ? rng.pick(tanks) : rng.pick(pool)).id,
    slot,
    level,
    mult,
  }));
  const waves: EnemyEntry[][] = [wave];
  if (boss) {
    const b = BOSSES[(floor / 10 - 1) % BOSSES.length];
    waves.push([
      { enemyId: b.id, slot: 0, level: level + 1, mult },
      { enemyId: rng.pick(pool).id, slot: 2, level, mult },
      { enemyId: rng.pick(pool).id, slot: 4, level, mult },
    ]);
  }
  const races = [...new Set(waves.flat().map((e) => ENEMIES.find((x) => x.id === e.enemyId)!.race))];
  return {
    floor, level, mult, boss, races, waves,
    reward: {
      starstone: boss ? 300 : floor % 5 === 0 ? 120 : 30,
      gold: 600 + floor * 120,
      exp: 150 + floor * 60,
      scroll: boss ? 2 : floor % 5 === 0 ? 1 : 0,
      prism: boss ? 10 : 0,
    },
  };
}
