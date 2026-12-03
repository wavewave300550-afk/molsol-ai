import type { UnitBalance } from '../../core/types';

/**
 * REAL character numbers (base stats at level 1 + skill number tables), keyed by
 * character id. Empty for now: the placeholder units use `testBalance.ts`.
 *
 * Example entry (same shape as the test sheet):
 *   char_example: {
 *     base: { hp: 1200, atk: 120, def: 80, spd: 100 },
 *     skills: { normal: { power: 100 }, passive: { atk: 10 }, ultimate: { power: 220 } },
 *   },
 */
export const CHARACTER_BALANCE: Record<string, UnitBalance> = {};
