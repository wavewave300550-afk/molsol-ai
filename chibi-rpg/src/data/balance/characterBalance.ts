import type { UnitBalance } from '../../core/types';

/**
 * REAL character numbers (base stats at level 1 + skill number tables), keyed
 * by character id. Stats grow with the account level like every unit
 * (TEST_TUNING.growthPerLevel). Ultimate cost is the shared full energy bar
 * (TEST_TUNING.energy.max).
 *
 * Tuned against the existing roster / enemy curve with auto-battle
 * simulations (chapter 1 + tower floors 1-30, also under-leveled):
 *  - Da Vinci (Tank): highest HP / DEF of the team, damage close to Aria's.
 *    Small shield on every Normal, permanent damage reduction, a little extra
 *    Ultimate energy when hit so the taunt + big shield comes back while he
 *    is being focused. Shields are his strongest tool, so they stay small.
 *  - Draco (Mage): ATK between Ember and Mochi, fragile (lowest DEF). Starts a
 *    bit below a pure DPS and ramps with Dragonblood stacks; ends up dealing
 *    about as much as Ember over a battle.
 */
export const CHARACTER_BALANCE: Record<string, UnitBalance> = {
  davinci: {
    base: { hp: 1500, atk: 105, def: 105, spd: 96 },
    skills: {
      // Normal: 90% ATK + shield 6% max HP for 1 of his turns
      normal: { power: 90, shield: 6, turns: 1 },
      // Passive: -10% damage taken; +4 energy each time he is hit (on top of the shared +10)
      passive: { reduce: 10, energy: 4 },
      // Ultimate: 100% ATK to all, shield 20% max HP for 2 turns, taunt all enemies for 1 of their turns
      ultimate: { power: 100, shield: 20, shieldTurns: 2, tauntTurns: 1 },
    },
  },
  draco: {
    base: { hp: 950, atk: 142, def: 55, spd: 106 },
    skills: {
      normal: { power: 105 },
      // Passive: +5% damage per stack, up to 5 stacks (+25%)
      passive: { percent: 5, stacks: 5 },
      ultimate: { power: 160 },
    },
  },
};
