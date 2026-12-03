import type { FormationSlot, ModelSpec, RaceId, Side, SkillNumbers, SkillSet, SkillSlot, StatId, Stats } from '../core/types';

export type BuffStat = Exclude<StatId, 'hp'>;

export interface ActiveBuff {
  /** Same source + stat refreshes instead of stacking. */
  key: string;
  stat: BuffStat;
  percent: number;
  /** null = lasts the whole battle */
  turnsLeft: number | null;
  /** Applied during the owner's own turn: skip the decrement at the end of that turn. */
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
  | { type: 'damage'; source: string; target: string; amount: number; advantage: boolean; hpAfter: number; slot: SkillSlot }
  | { type: 'heal'; source: string; target: string; amount: number; hpAfter: number }
  | { type: 'buff'; source: string; target: string; stat: BuffStat; percent: number; turns: number | null }
  | { type: 'buff-expire'; target: string; stat: BuffStat }
  | { type: 'energy'; unit: string; energy: number }
  | { type: 'death'; unit: string };

export interface ActionResult {
  actor: string;
  slot: SkillSlot;
  /** Main target (for camera / animation). */
  target: string | null;
  events: BattleEvent[];
}

export type BattleOutcome = 'victory' | 'defeat' | null;
