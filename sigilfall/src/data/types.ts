import type { Race } from './races';
import type { ModelSpec } from '../render/models/spec';

export type Role = 'Guardian' | 'Warrior' | 'Assassin' | 'Ranger' | 'Mage' | 'Support';

export type StatKey = 'atk' | 'def' | 'spd' | 'crit';

/** Who an ability hits. Rows: front = slots 0-1, back = slots 2-4. */
export type TargetSpec =
  | 'single' // the tapped / focused enemy
  | 'allEnemies'
  | 'frontRow' // the enemy front row (falls back to back row when empty)
  | 'backRow'
  | 'random' // `hits` strikes on random living enemies
  | 'targetRow' // the whole row of the focused enemy
  | 'none'; // no damage (pure support)

export type EffectTarget = 'hitTargets' | 'primaryTarget' | 'self' | 'allAllies' | 'lowestAlly' | 'allEnemies';

export type EffectSpec =
  | { type: 'buff' | 'debuff'; target: EffectTarget; stat: StatKey; value: number; turns: number; chance?: number }
  | { type: 'burn'; target: EffectTarget; value: number; turns: number; chance?: number } // value = fraction of caster ATK per turn
  | { type: 'stun'; target: EffectTarget; turns: number; chance?: number }
  | { type: 'shield'; target: EffectTarget; value: number; scale: 'casterMaxHp' | 'casterAtk'; turns: number }
  | { type: 'heal'; target: EffectTarget; value: number; scale: 'casterAtk' | 'targetMaxHp' }
  | { type: 'regen'; target: EffectTarget; value: number; turns: number } // fraction of target max HP per turn
  | { type: 'energy'; target: EffectTarget; value: number } // + or -
  | { type: 'cleanse'; target: EffectTarget };

/** Visual effect identifiers; the renderer maps each to a composed VFX routine. */
export type VfxId =
  // normal attacks
  | 'slash' | 'heavySlash' | 'thrust' | 'smash' | 'claw' | 'bite' | 'arrow' | 'bolt' | 'talisman' | 'holyBolt'
  | 'shadowBolt' | 'prism' | 'fireSpit' | 'riftSlash' | 'scythe' | 'twinSlash' | 'beam'
  // ultimates
  | 'aegis' | 'petals' | 'breath' | 'dive' | 'roar' | 'arrowRain' | 'lanterns' | 'spirits' | 'sanctuary'
  | 'judgment' | 'eclipse' | 'darkMoon' | 'worldSever' | 'singularity'
  | 'meteor' | 'quake' | 'nova' | 'drain' | 'flurry' | 'healWave' | 'tide' | 'sunburst';

/** Body animation used when performing the ability. */
export type AttackAnim = 'slash' | 'thrust' | 'smash' | 'shoot' | 'cast' | 'claw' | 'bite' | 'spin';

export interface AbilityDef {
  name: string;
  desc: string;
  target: TargetSpec;
  /** damage multiplier of ATK per hit (0 for no damage) */
  mult: number;
  /** strikes per target (or total strikes for 'random') */
  hits?: number;
  /** fraction of the target's DEF ignored */
  defIgnore?: number;
  /** extra fraction of damage dealt to the other units in the primary target's row */
  splash?: number;
  /** bonus damage multiplier vs targets below 50% HP */
  lowHpBonus?: number;
  /** after damage, defeat non-boss enemies below this HP fraction */
  execute?: number;
  /** fraction of damage dealt healed back to the user */
  lifesteal?: number;
  effects?: EffectSpec[];
  vfx: VfxId;
  anim: AttackAnim;
  /** dashes to the target to strike */
  melee?: boolean;
}

export interface PassiveDef {
  id: string; // key into the passive handler registry
  name: string;
  desc: string;
}

export interface BaseStats {
  hp: number;
  atk: number;
  def: number;
  spd: number;
  crit: number; // 0..1
}

export interface UnitDef {
  id: string;
  name: string;
  title: string;
  race: Race;
  role: Role;
  base: BaseStats;
  normal: AbilityDef;
  passive: PassiveDef;
  ultimate: AbilityDef;
  model: ModelSpec;
  /** combat scale of the miniature (bosses are bigger) */
  scale?: number;
  isBoss?: boolean;
}

export interface HeroDef extends UnitDef {
  rarity: 'SSR';
  bio: string;
  /** spoken on the ultimate cut-in */
  quote: string;
}

export type EnemyDef = UnitDef;
