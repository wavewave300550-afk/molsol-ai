import type { AbilityDef, StatKey, UnitDef } from '../data/types';

export type Side = 'hero' | 'enemy';

export type StatusKind = 'buff' | 'debuff' | 'burn' | 'stun' | 'shield' | 'regen';

export interface Status {
  kind: StatusKind;
  stat?: StatKey;
  /** buff/debuff: fraction; burn: damage per tick; shield: remaining absorb; regen: fraction of max HP */
  value: number;
  turns: number;
  /** set when applied during the owner's own turn so it is not consumed by that same turn's end */
  fresh?: boolean;
}

export interface BattleUnit {
  uid: number;
  def: UnitDef;
  side: Side;
  slot: number;
  level: number;
  stars: number;
  maxHp: number;
  hp: number;
  baseAtk: number;
  baseDef: number;
  baseSpd: number;
  baseCrit: number;
  energy: number;
  alive: boolean;
  statuses: Status[];
  av: number;
  /** passive bookkeeping (stacks, once-per-battle flags...) */
  flags: Record<string, number>;
  isBoss: boolean;
  wave: number;
}

export interface HeroEntry {
  heroId: string;
  slot: number;
  level: number;
  stars: number;
}

export interface EnemyEntry {
  enemyId: string;
  slot: number;
  level: number;
  /** stat multiplier (difficulty scaling) */
  mult?: number;
}

export interface BattleSetup {
  heroes: HeroEntry[];
  waves: EnemyEntry[][];
  seed: number;
}

export type BattleEvent =
  | { t: 'damage'; src: number; dst: number; amount: number; crit: boolean; adv: boolean; absorbed: number; hp: number; shield: number; killed: boolean; dot?: boolean; counter?: boolean }
  | { t: 'heal'; src: number; dst: number; amount: number; hp: number }
  | { t: 'shield'; src: number; dst: number; amount: number; shield: number }
  | { t: 'status'; dst: number; kind: StatusKind; stat?: StatKey; value: number; turns: number }
  | { t: 'expire'; dst: number; kind: StatusKind; stat?: StatKey }
  | { t: 'energy'; dst: number; energy: number; delta: number }
  | { t: 'death'; dst: number }
  | { t: 'passive'; src: number; name: string }
  | { t: 'survive'; dst: number; hp: number }
  | { t: 'stunned'; dst: number }
  | { t: 'counter'; src: number; dst: number }
  | { t: 'execute'; dst: number }
  | { t: 'cleanse'; dst: number }
  | { t: 'spawn'; dst: number };

export interface ActionResult {
  actor: number;
  kind: 'normal' | 'ultimate';
  ability: AbilityDef;
  /** primary targets (for animation aiming) */
  targets: number[];
  /** groups of events, each group lands at one impact moment */
  hits: BattleEvent[][];
  /** follow-up events (effects, passives, counters, deaths) */
  post: BattleEvent[];
}

export type Outcome = 'win' | 'lose' | 'wave' | null;
