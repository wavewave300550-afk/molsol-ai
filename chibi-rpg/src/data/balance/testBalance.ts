import type { UnitBalance } from '../../core/types';

/**
 * ============================================================================
 *  TEST NUMBERS ONLY
 * ============================================================================
 * Every number used for testing the battle lives in this file, separate from
 * the character / enemy definitions. Replace or extend this sheet when real
 * balance values are decided; definitions do not need to change.
 *
 * Skill number tables: keys match the `{key}` placeholders and effect fields in
 * the skill definitions (e.g. `power`, `heal`, `atk`, `turns`).
 *   power   : % of ATK dealt as damage
 *   heal    : % of the target's max HP restored
 *   atk/def/spd : % stat increase
 *   turns   : duration in the owner's turns (no `turns` = whole battle)
 */

export interface BattleTuning {
  /** Stats grow by this fraction of the level-1 value per level. */
  growthPerLevel: number;
  /** Defense curve constant at level 1 (scaled with the defender's level). */
  defenseK: number;
  /** Random damage spread, e.g. 0.05 = ±5 %. */
  damageVariance: number;
  energy: {
    max: number;
    start: number;
    onNormalAttack: number;
    onHit: number;
  };
  boss: { hp: number; atk: number; def: number };
}

export const TEST_TUNING: BattleTuning = {
  growthPerLevel: 0.08,
  defenseK: 200,
  damageVariance: 0.05,
  energy: {
    max: 100,
    start: 50,
    onNormalAttack: 25,
    onHit: 10,
  },
  boss: { hp: 3, atk: 1.25, def: 1.2 },
};

/** Account level a fresh save starts with. */
export const TEST_START_ACCOUNT_LEVEL = 1;
export const TEST_MAX_ACCOUNT_LEVEL = 60;

export const TEST_UNIT_BALANCE: Record<string, UnitBalance> = {
  // --- placeholder characters ------------------------------------------------
  test_aria: {
    base: { hp: 1300, atk: 120, def: 90, spd: 98 },
    skills: { normal: { power: 100 }, passive: { def: 20 }, ultimate: { power: 300, atk: 20, turns: 2 } },
  },
  test_ember: {
    base: { hp: 1150, atk: 140, def: 70, spd: 104 },
    skills: { normal: { power: 100 }, passive: { atk: 10, turns: 2 }, ultimate: { power: 150 } },
  },
  test_mochi: {
    base: { hp: 950, atk: 150, def: 55, spd: 115 },
    skills: { normal: { power: 105 }, passive: { spd: 15 }, ultimate: { power: 320 } },
  },
  test_seraphine: {
    base: { hp: 1000, atk: 105, def: 65, spd: 108 },
    skills: { normal: { power: 90 }, passive: { heal: 5 }, ultimate: { heal: 30, def: 25, turns: 2 } },
  },
  test_prisma: {
    base: { hp: 900, atk: 135, def: 50, spd: 100 },
    skills: { normal: { power: 100 }, passive: { spd: 10, turns: 2 }, ultimate: { power: 130, atk: 20, turns: 2 } },
  },

  // --- placeholder enemies ---------------------------------------------------
  foe_moss_slime: {
    base: { hp: 1500, atk: 90, def: 50, spd: 85 },
    skills: { normal: { power: 100 }, passive: { heal: 5 }, ultimate: { power: 220 } },
  },
  foe_thorn_pup: {
    base: { hp: 1300, atk: 105, def: 40, spd: 102 },
    skills: { normal: { power: 100 }, passive: { atk: 10, turns: 2 }, ultimate: { power: 220 } },
  },
  foe_wisp: {
    base: { hp: 1200, atk: 105, def: 35, spd: 110 },
    skills: { normal: { power: 100 }, passive: { spd: 10 }, ultimate: { power: 110 } },
  },
  foe_drakeling: {
    base: { hp: 1700, atk: 110, def: 60, spd: 92 },
    skills: { normal: { power: 100 }, passive: { def: 15 }, ultimate: { power: 120 } },
  },
  foe_bandit: {
    base: { hp: 1400, atk: 115, def: 45, spd: 106 },
    skills: { normal: { power: 100 }, passive: { atk: 10, turns: 2 }, ultimate: { power: 230 } },
  },
  foe_shade_imp: {
    base: { hp: 1300, atk: 115, def: 40, spd: 112 },
    skills: { normal: { power: 100 }, passive: { spd: 10 }, ultimate: { power: 115 } },
  },
  foe_glim_sprite: {
    base: { hp: 1350, atk: 100, def: 45, spd: 100 },
    skills: { normal: { power: 100 }, passive: { heal: 5 }, ultimate: { power: 110 } },
  },
  foe_rift_eye: {
    base: { hp: 1500, atk: 110, def: 55, spd: 96 },
    skills: { normal: { power: 100 }, passive: { def: 15 }, ultimate: { power: 115 } },
  },
  foe_moon_witch: {
    base: { hp: 1900, atk: 125, def: 55, spd: 108 },
    skills: { normal: { power: 100 }, passive: { atk: 10, turns: 2 }, ultimate: { power: 120 } },
  },
};
