/**
 * Passive ability handlers. Passives trigger automatically through these hooks; each
 * UnitDef.passive.id selects one handler. Add a new passive by adding an entry here.
 */
import type { StatKey } from '../data/types';
import type { BattleUnit } from './types';
import type { Battle } from './engine';

export interface PassiveHooks {
  onBattleStart?(b: Battle, u: BattleUnit): void;
  onTurnStart?(b: Battle, u: BattleUnit): void;
  /** modify a computed stat */
  statMod?(b: Battle, u: BattleUnit, stat: StatKey, value: number): number;
  /** outgoing damage multiplier */
  dealMult?(b: Battle, u: BattleUnit, target: BattleUnit): number;
  /** incoming damage multiplier */
  takeMult?(b: Battle, u: BattleUnit, attacker: BattleUnit | null): number;
  critDmgBonus?(u: BattleUnit): number;
  onCrit?(b: Battle, u: BattleUnit): void;
  afterDamageDealt?(b: Battle, u: BattleUnit, target: BattleUnit, amount: number): void;
  onKill?(b: Battle, u: BattleUnit, victim: BattleUnit): void;
  /** any unit on the opposing side of `u` died */
  onFoeDeath?(b: Battle, u: BattleUnit, victim: BattleUnit): void;
  /** return true to survive a lethal blow */
  onLethal?(b: Battle, u: BattleUnit): boolean;
  /** struck by a direct (non-DoT, non-counter) enemy attack, once per enemy action */
  onStruck?(b: Battle, u: BattleUnit, attacker: BattleUnit): void;
  afterNormal?(b: Battle, u: BattleUnit): void;
  onDrain?(b: Battle, u: BattleUnit): void;
}

const once = (u: BattleUnit, key: string): boolean => {
  if (u.flags[key]) return false;
  u.flags[key] = 1;
  return true;
};

export const PASSIVES: Record<string, PassiveHooks> = {
  none: {},

  // ---------------------------------------------------------------- heroes
  otherworld_insight: {
    onBattleStart(b, u) {
      b.passiveNote(u);
      b.addEnergy(u, 40);
    },
    onCrit(b, u) {
      if (b.oncePerAction(u, 'oi')) b.addEnergy(u, 10);
    },
  },
  temporal_flux: {
    statMod: (_b, _u, stat, v) => (stat === 'crit' ? v + 0.1 : v),
    onDrain(b, u) {
      if (b.oncePerAction(u, 'tf')) {
        b.passiveNote(u);
        b.addEnergy(u, 10);
      }
    },
  },
  bulwark_vow: {
    takeMult: () => 0.85,
    onTurnStart(b, u) {
      const ally = b.lowestAlly(u);
      if (ally && ally.hp < ally.maxHp) {
        b.passiveNote(u);
        b.addShield(u, ally, Math.round(u.maxHp * 0.08), 2);
      }
    },
  },
  still_blade: {
    critDmgBonus: () => 0.2,
    onCrit(b, u) {
      if (b.oncePerAction(u, 'sb')) b.addEnergy(u, 12);
    },
  },
  wyrm_blood: {
    statMod: (_b, u, stat, v) => (stat === 'atk' ? v * (1 + 0.4 * (1 - u.hp / u.maxHp)) : v),
  },
  tempest_momentum: {
    statMod: (_b, u, stat, v) => (stat === 'spd' ? v * (1 + 0.06 * (u.flags.momentum ?? 0)) : v),
    afterNormal(b, u) {
      if ((u.flags.momentum ?? 0) < 4) {
        u.flags.momentum = (u.flags.momentum ?? 0) + 1;
        b.passiveNote(u);
      }
    },
  },
  thick_hide: {
    onTurnStart(b, u) {
      if (u.hp < u.maxHp) {
        b.passiveNote(u);
        b.heal(u, u, Math.round(u.maxHp * 0.05));
      }
    },
  },
  hunters_instinct: {
    dealMult: (_b, _u, t) => (t.hp / t.maxHp < 0.5 ? 1.25 : 1),
  },
  undying_echo: {
    onLethal(b, u) {
      if (!once(u, 'undying')) return false;
      b.passiveNote(u);
      u.hp = 1;
      b.addShield(u, u, Math.round(u.maxHp * 0.3), 2);
      return true;
    },
  },
  spirit_veil: {
    onBattleStart(b, u) {
      b.passiveNote(u);
      for (const a of b.allies(u)) b.addShield(u, a, Math.round(u.maxHp * 0.1), 2);
    },
  },
  blessed_aura: {
    onTurnStart(b, u) {
      const ally = b.lowestAlly(u);
      if (ally && ally.hp < ally.maxHp) {
        b.passiveNote(u);
        b.heal(u, ally, Math.round(b.stat(u, 'atk') * 1.0));
      }
    },
  },
  holy_retribution: {
    onStruck(b, u, attacker) {
      if (u.alive && attacker.alive && b.rng.chance(0.3)) {
        b.passiveNote(u);
        b.counter(u, attacker, 0.6);
      }
    },
  },
  bloodthirst: {
    afterDamageDealt(b, u, _t, amount) {
      b.pendingLifesteal(u, amount * 0.15);
    },
    onKill(b, u) {
      b.passiveNote(u);
      b.addEnergy(u, 25);
    },
  },
  soul_siphon: {
    onFoeDeath(b, u) {
      if (!u.alive) return;
      b.passiveNote(u);
      b.addEnergy(u, 20);
    },
  },

  // ---------------------------------------------------------------- enemies
  alpha_rage: {
    statMod: (_b, u, stat, v) => (stat === 'atk' && u.hp / u.maxHp < 0.5 ? v * 1.3 : v),
  },
  ash_scales: { takeMult: () => 0.8 },
  tolling_bell: {
    onTurnStart(b, u) {
      if (u.hp < u.maxHp) {
        b.passiveNote(u);
        b.heal(u, u, Math.round(u.maxHp * 0.04));
      }
    },
  },
  twin_halo: { takeMult: (_b, u) => (u.hp / u.maxHp > 0.5 ? 0.8 : 1) },
  crown_of_nothing: {
    statMod: (_b, u, stat, v) => (stat === 'atk' ? v * (1 + 0.05 * (u.flags.crown ?? 0)) : v),
    onTurnStart(b, u) {
      if ((u.flags.crown ?? 0) < 5) {
        u.flags.crown = (u.flags.crown ?? 0) + 1;
        b.passiveNote(u);
      }
    },
  },
};

export function passiveOf(u: BattleUnit): PassiveHooks {
  return PASSIVES[u.def.passive.id] ?? PASSIVES.none;
}
