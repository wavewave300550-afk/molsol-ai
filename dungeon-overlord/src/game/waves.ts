// Raid generation: party composition and difficulty scale with the wave number,
// the Dungeon Core level and the player's defences (more traps -> more rogues, etc).
import { ADV, ADV_LIST, CORE_LEVELS, HEROES, SPECIES } from './data';
import { rng } from './rng';
import type { AdvClass, AdvVariant, GameState } from './types';

export interface WaveMember { cls: AdvClass; variant: AdvVariant; heroIndex?: number }
export interface WaveGroup { delay: number; members: WaveMember[] }
export interface WavePlan {
  wave: number;
  kind: 'normal' | 'elite' | 'hero';
  groups: WaveGroup[];
  /** stat multiplier applied to every adventurer */
  mult: number;
  count: number;
  /** party level shown in the UI */
  level: number;
}

/** Raiders come back weakened after consecutive defeats: fraction of power removed. */
export function retryBonus(retry: number): number { return 0.1 * Math.min(4, retry); }

export function waveMult(wave: number, coreLevel: number): number {
  const w = wave - 1;
  return (1 + 0.11 * w + 0.0025 * w * w) * (1 + CORE_LEVELS[coreLevel - 1].difficulty);
}

export function waveKind(wave: number): WavePlan['kind'] {
  if (wave % 10 === 0) return 'hero';
  if (wave % 5 === 0) return 'elite';
  return 'normal';
}

export function generateWave(s: GameState): WavePlan {
  const wave = s.wave;
  const r = rng(s.seed * 7919 + wave * 104729);
  const kind = waveKind(wave);
  const unlocked = ADV_LIST.filter((c) => ADV[c].firstWave <= wave);

  // adaptive weights: the raid adapts to the player's dungeon
  const traps = s.traps.length;
  const undead = s.monsters.filter((m) => m.post && SPECIES[m.species].race === 'undead').length;
  const demons = s.monsters.filter((m) => m.post && SPECIES[m.species].race === 'demon').length;
  const weight: Record<AdvClass, number> = {
    knight: 1.1, warrior: 1.3, assassin: 0.8, archer: 1.1, mage: 0.9, priest: 0.8,
    paladin: 0.6 + 0.25 * (undead + demons), rogue: 0.5 + 0.22 * traps,
  };

  const budget = 4 + wave * 1.55;
  const maxMembers = Math.min(16, 2 + Math.floor(wave * 0.55));
  const members: WaveMember[] = [];

  if (kind === 'hero') {
    const n = Math.min(8, 2 + Math.floor((wave - 10) / 10));
    const start = Math.floor(wave / 10) - 1;
    const picks: number[] = [];
    // always a tank, a healer and damage; then rotate through the remaining heroes
    const order = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let i = 0; i < n; i++) picks.push(order[(i + (i >= 4 ? start : 0)) % order.length]);
    for (const hi of [...new Set(picks)]) members.push({ cls: HEROES[hi].cls, variant: 'hero', heroIndex: hi });
  }
  if (kind === 'elite') {
    const n = 1 + Math.floor(wave / 15);
    const pool: AdvClass[] = unlocked.filter((c) => c !== 'priest');
    for (let i = 0; i < n; i++) members.push({ cls: pool[Math.floor(r() * pool.length)], variant: 'elite' });
  }

  let spent = members.reduce((a, m) => a + ADV[m.cls].cost * (m.variant === 'hero' ? 4 : m.variant === 'elite' ? 2.5 : 1), 0);
  const normalBudget = kind === 'hero' ? budget * 0.25 : budget;
  spent = kind === 'hero' ? 0 : spent;
  // guarantee a front liner
  const front: AdvClass = unlocked.includes('knight') && r() < 0.6 ? 'knight' : 'warrior';
  if (kind !== 'hero') { members.push({ cls: front, variant: 'normal' }); spent += ADV[front].cost; }
  let guard = 0;
  while (spent < normalBudget && members.length < maxMembers + (kind === 'hero' ? 4 : 0) && guard++ < 100) {
    const total = unlocked.reduce((a, c) => a + weight[c], 0);
    let x = r() * total;
    let pick = unlocked[0];
    for (const c of unlocked) { x -= weight[c]; if (x <= 0) { pick = c; break; } }
    // keep healers rare
    if (pick === 'priest' && members.filter((m) => m.cls === 'priest').length >= Math.max(1, Math.floor(members.length / 5))) continue;
    members.push({ cls: pick, variant: 'normal' });
    spent += ADV[pick].cost;
  }

  // order: tanks first, then melee, then ranged / support; split into parties of up to 6
  const rank: Record<string, number> = { tank: 0, melee: 1, assassin: 1, ranged: 2, caster: 2, support: 3 };
  members.sort((a, b) => (rank[ADV[a.cls].role] - rank[ADV[b.cls].role]) || (a.variant === 'hero' ? -1 : 1));
  const groups: WaveGroup[] = [];
  const size = 6;
  const nGroups = Math.ceil(members.length / size);
  for (let g = 0; g < nGroups; g++) {
    const part = members.filter((_, i) => i % nGroups === g);
    groups.push({ delay: g * 9, members: part });
  }
  if (kind === 'hero') {
    // heroes arrive last, after their escort softened the dungeon
    for (const g of groups) g.members.sort((a, b) => (a.variant === 'hero' ? 1 : 0) - (b.variant === 'hero' ? 1 : 0));
  }
  const mult = waveMult(wave, s.coreLevel) * (1 - retryBonus(s.retry ?? 0));
  return { wave, kind, groups, mult, count: members.length, level: Math.max(1, Math.round(wave * 1.2 + (s.coreLevel - 1) * 2)) };
}
