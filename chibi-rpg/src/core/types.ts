/**
 * Shared type definitions.
 *
 * Character / enemy *definitions* (identity, race, model, what each skill does)
 * never contain numbers. All numbers (stats, skill power, durations) live in a
 * separate balance sheet keyed by the unit id, see `src/data/balance/`.
 */

export type RaceId = 'human' | 'dragon' | 'beast' | 'ghost' | 'light' | 'dark' | 'dimension';

export type Side = 'player' | 'enemy';

/** Formation: 2 slots in the front row, 3 in the back row. */
export type Row = 'front' | 'back';
export interface FormationSlot {
  row: Row;
  /** front: 0..1, back: 0..2 */
  index: number;
}

export type StatId = 'hp' | 'atk' | 'def' | 'spd';

/**
 * Stats a buff can change. atk / def / spd scale the stat; the two damage
 * modifiers are plain percentages: dmgBonus raises damage dealt, dmgReduction
 * lowers damage taken.
 */
export type BuffStatId = 'atk' | 'def' | 'spd' | 'dmgBonus' | 'dmgReduction';
export interface Stats {
  hp: number;
  atk: number;
  def: number;
  spd: number;
}

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export type TargetSelector =
  | 'enemy-single' // the chosen target (tap) or the AI's choice
  | 'enemy-all'
  | 'ally-all'
  | 'ally-lowest' // ally with the lowest HP %
  | 'self';

/**
 * Numeric fields of an effect are *keys* into the skill's number table in the
 * balance sheet, e.g. `{ kind: 'damage', power: 'power' }` + `{ power: 120 }`.
 */
export type EffectDef =
  | { kind: 'damage'; target: TargetSelector; power: string }
  | { kind: 'heal'; target: TargetSelector; percentMaxHp: string }
  /** `maxStacks`: re-applying adds a stack (value × stacks) up to the max instead of refreshing. */
  | { kind: 'buff'; target: TargetSelector; stat: BuffStatId; percent: string; turns?: string; maxStacks?: string }
  /** Absorbs damage before HP. Amount = % of the target's max HP. */
  | { kind: 'shield'; target: TargetSelector; percentMaxHp: string; turns?: string }
  /** Taunted units must aim their single-target skills at the taunter. */
  | { kind: 'taunt'; target: TargetSelector; turns: string }
  /** Adds Ultimate energy. */
  | { kind: 'energy'; target: TargetSelector; amount: string };

/**
 * battle-start / turn-start: as named. after-attack: after the unit's Normal.
 * after-ultimate: after the unit's Ultimate. when-hit: after the unit takes
 * damage from an enemy action (once per action).
 */
export type PassiveTrigger = 'battle-start' | 'turn-start' | 'after-attack' | 'after-ultimate' | 'when-hit';

export interface PassiveHook {
  trigger: PassiveTrigger;
  effects: EffectDef[];
}

export interface ActiveSkillDef {
  name: string;
  /** Description template. `{key}` is replaced with the number from the balance sheet. */
  description: string;
  effects: EffectDef[];
  /** How the skill looks when used. */
  style: 'melee' | 'ranged' | 'magic' | 'support';
}

export interface PassiveSkillDef {
  name: string;
  description: string;
  trigger: PassiveTrigger;
  effects: EffectDef[];
  /** More trigger → effects pairs, for a passive that reacts to several events. */
  also?: PassiveHook[];
}

export interface SkillSet {
  normal: ActiveSkillDef;
  passive: PassiveSkillDef;
  ultimate: ActiveSkillDef;
}

export type SkillSlot = keyof SkillSet;

// ---------------------------------------------------------------------------
// Models (temporary placeholder models now, real models later)
// ---------------------------------------------------------------------------

export type EyeStyle = 'sparkle' | 'gentle' | 'sharp' | 'sleepy' | 'dot' | 'angry';

export interface PlaceholderModelSpec {
  kind: 'placeholder';
  body: 'chibi' | 'blob' | 'floater';
  skin: string;
  hair: string;
  outfit: string;
  accent: string;
  eyes: string;
  eyeStyle: EyeStyle;
  hairStyle?: 'bob' | 'spiky' | 'long' | 'twin' | 'hood' | 'none';
  /** Item in hand, purely visual. */
  prop?: 'sword' | 'staff' | 'orb' | 'claw' | 'lantern' | 'none';
  scale?: number;
}

/** Future: real models from reference art. */
export interface GltfModelSpec {
  kind: 'gltf';
  url: string;
  scale?: number;
}

/** A dedicated, hand-built chibi model for a real character (see `src/render/models/characters/`). */
export interface CharacterModelSpec {
  kind: 'character';
  id: 'davinci' | 'draco';
  scale?: number;
}

export type ModelSpec = PlaceholderModelSpec | GltfModelSpec | CharacterModelSpec;

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/** Combat role, shown on the character screens. */
export type CharacterRole = 'tank' | 'warrior' | 'mage' | 'ranger' | 'support';

export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  race: RaceId;
  /** Every playable character is SSR. */
  rarity: 'SSR';
  /** Formation row the character fights in (team slots of that row only). */
  position: Row;
  role?: CharacterRole;
  model: ModelSpec;
  skills: SkillSet;
  /** true for temporary test characters that will be replaced. */
  placeholder?: boolean;
}

export interface EnemyDef {
  id: string;
  name: string;
  race: RaceId;
  model: ModelSpec;
  skills: SkillSet;
  placeholder?: boolean;
}

export type SkillNumbers = Record<string, number>;

/** Numbers for one unit (character or enemy). */
export interface UnitBalance {
  /** Stats at level 1. */
  base: Stats;
  skills: Record<SkillSlot, SkillNumbers>;
}

// ---------------------------------------------------------------------------
// Stages
// ---------------------------------------------------------------------------

export interface EnemyPlacement {
  enemyId: string;
  slot: FormationSlot;
  boss?: boolean;
}

export type ArenaTheme = 'meadow' | 'tower';

export interface StageDef {
  id: string;
  mode: 'adventure' | 'tower';
  name: string;
  /** Short label, e.g. "1-3" or "12F". */
  label: string;
  enemyLevel: number;
  enemies: EnemyPlacement[];
  arena: ArenaTheme;
}

export interface ChapterDef {
  id: string;
  name: string;
  subtitle: string;
  stages: StageDef[];
}

export interface TeamSlot {
  characterId: string;
  slot: FormationSlot;
}
