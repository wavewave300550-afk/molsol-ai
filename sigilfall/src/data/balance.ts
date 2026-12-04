/**
 * Central balance values. Everything numeric that designers would tune lives here.
 */
import type { BaseStats } from './types';

export const MAX_LEVEL = 60;
export const MAX_STARS = 5;
export const TEAM_SIZE = 5;
/** slot indices 0-1 are the front row, 2-4 the back row */
export const FRONT_SLOTS = [0, 1] as const;
export const BACK_SLOTS = [2, 3, 4] as const;

// ---------------------------------------------------------------- energy
export const ENERGY_MAX = 100;
export const ENERGY_START = 20;
export const ENERGY_ON_NORMAL = 25;
export const ENERGY_ON_HIT = 8; // when taking damage (once per enemy action)
export const ENERGY_ON_KILL = 10;

// ---------------------------------------------------------------- combat
export const BASE_CRIT_DMG = 1.5;
/** DEF mitigation constant: reduction = DEF / (DEF + DEF_K * levelFactor(attackerLevel)) */
export const DEF_K = 1200;
export const DAMAGE_VARIANCE = 0.05;
/** Action-value timeline: a unit acts every AV_BASE / SPD units of time. */
export const AV_BASE = 10000;

/** Enemies are tuned separately from heroes: tougher and harder-hitting per point of base stat. */
export const ENEMY_HP_SCALE = Number((globalThis as any).process?.env?.SGF_EHP ?? 1.7);
export const ENEMY_ATK_SCALE = Number((globalThis as any).process?.env?.SGF_EATK ?? 2.9);
export const BOSS_HP_SCALE = Number((globalThis as any).process?.env?.SGF_BHP ?? 0.75);
export const BOSS_ATK_SCALE = Number((globalThis as any).process?.env?.SGF_BATK ?? 2.3);

// ---------------------------------------------------------------- levels
export function levelFactor(level: number): number {
  return 1 + 0.1 * (level - 1);
}

/** Account EXP needed to go from `level` to `level + 1`. */
export function expToNext(level: number): number {
  if (level >= MAX_LEVEL) return Infinity;
  return Math.round(80 + 45 * Math.pow(level, 1.6));
}

/** Awakening (duplicate-based progression): stat multiplier per star. */
export function starMultiplier(stars: number): number {
  return 1 + 0.1 * stars;
}
/** Hero shards needed to reach star `toStar` (1..5). */
export const AWAKEN_SHARDS = [0, 10, 20, 30, 40, 50];
/** Gold needed to reach star `toStar` (1..5). */
export const AWAKEN_GOLD = [0, 5000, 12000, 25000, 45000, 70000];
/** Shards granted when a duplicate hero is summoned. */
export const DUPLICATE_SHARDS = 10;

export interface ScaledStats {
  maxHp: number;
  atk: number;
  def: number;
  spd: number;
  crit: number;
}

export function scaleStats(base: BaseStats, level: number, stars = 0, mult = 1): ScaledStats {
  const lf = levelFactor(level) * starMultiplier(stars) * mult;
  return {
    maxHp: Math.round(base.hp * lf),
    atk: Math.round(base.atk * lf),
    def: Math.round(base.def * lf),
    spd: base.spd + stars, // a star also adds 1 SPD
    crit: base.crit,
  };
}

/** A single number summarising unit strength, shown in the UI. */
export function powerRating(s: ScaledStats): number {
  return Math.round(s.maxHp * 0.12 + s.atk * 1.0 + s.def * 0.8 + (s.spd - 90) * 25 + s.crit * 1000);
}

// ---------------------------------------------------------------- summoning
export const SUMMON_COST_SINGLE = 100; // starstones
export const SUMMON_COST_TEN = 1000;
export const SUMMON_PITY = 40; // a hero is guaranteed by this many pulls without one

// ---------------------------------------------------------------- rewards
export function stageExp(recLevel: number, firstClear: boolean): number {
  const v = Math.round(expToNext(recLevel) * 1.35 + 60);
  return firstClear ? v : Math.round(v * 0.4);
}
export function stageGold(recLevel: number, firstClear: boolean): number {
  const v = 400 + recLevel * 180;
  return firstClear ? v : Math.round(v * 0.5);
}
