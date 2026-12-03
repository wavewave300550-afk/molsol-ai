import type { BuffStatId, FormationSlot, ModelSpec, RaceId, Side, SkillNumbers, SkillSet, SkillSlot, Stats } from '../core/types';

export type BuffStat = BuffStatId;

export interface ActiveBuff {
  /** Same source + stat refreshes (or adds a stack) instead of adding a second buff. */
  key: string;
  stat: BuffStat;
  /** Value of one stack. */
  percent: number;
  stacks: number;
  maxStacks: number;
  /** null = lasts the whole battle */
  turnsLeft: number | null;
  /** Applied during the owner's own turn: skip the decrement at the end of that turn. */
  fresh: boolean;
}

export interface ActiveShield {
  key: string;
  source: string;
  amount: number;
  turnsLeft: number | null;
  fresh: boolean;
}

export interface ActiveTaunt {
  /** uid of the taunting unit. */
  by: string;
  turnsLeft: number;
  fresh: boolean;
}

export interface BattleUnit {
  uid: string;
  defId: string;
  name: string;
  side: Side;
  race: RaceId;
  slot: FormationSlot;
  level: number;
  boss: boolean;
  model: ModelSpec;
  skills: SkillSet;
  numbers: Record<SkillSlot, SkillNumbers>;
  /** Stats after level scaling (and boss multiplier), before buffs. */
  stats: Stats;
  hp: number;
  energy: number;
  buffs: ActiveBuff[];
  shields: ActiveShield[];
  taunt: ActiveTaunt | null;
  alive: boolean;
  actedThisRound: boolean;
}

export interface UnitInit {
  uid: string;
  defId: string;
  name: string;
  side: Side;
  race: RaceId;
  slot: FormationSlot;
  level: number;
  boss: boolean;
  model: ModelSpec;
  skills: SkillSet;
  numbers: Record<SkillSlot, SkillNumbers>;
  baseStats: Stats;
}

export type BattleEvent =
  | { type: 'round'; round: number }
  | { type: 'skill'; unit: string; slot: SkillSlot; name: string; targets: string[] }
  /** amount = damage after modifiers; absorbed = part taken by shields (HP loss = amount - absorbed). */
  | { type: 'damage'; source: string; target: string; amount: number; absorbed: number; shieldAfter: number; advantage: boolean; hpAfter: number; slot: SkillSlot }
  | { type: 'heal'; source: string; target: string; amount: number; hpAfter: number }
  /** percent = total value (one stack × stacks). */
  | { type: 'buff'; source: string; target: string; stat: BuffStat; percent: number; turns: number | null; stacks: number; maxStacks: number }
  | { type: 'buff-expire'; target: string; stat: BuffStat }
  | { type: 'shield'; source: string; target: string; amount: number; total: number; turns: number | null }
  | { type: 'shield-expire'; target: string; total: number }
  | { type: 'taunt'; source: string; target: string; turns: number }
  | { type: 'taunt-expire'; target: string }
  | { type: 'energy'; unit: string; energy: number; gain?: number }
  | { type: 'death'; unit: string };

export interface ActionResult {
  actor: string;
  slot: SkillSlot;
  /** Main target (for camera / animation). */
  target: string | null;
  events: BattleEvent[];
}

export type BattleOutcome = 'victory' | 'defeat' | null;
