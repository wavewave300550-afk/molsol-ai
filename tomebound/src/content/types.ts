import type * as THREE from 'three';
import type { World } from '../world/World';
import type { Player } from '../entities/Player';
import type { Entity } from '../entities/Entity';
import type { Enemy } from '../entities/Enemy';

/* -------------------------------------------------------------------------- */
/* Elements                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Element tag carried by every grimoire, spell and damage event. Only the
 * neutral "arcane" element exists today. The elemental system (resistances,
 * reactions, status effects) is intentionally not implemented yet; when it
 * is, it plugs in as a DamageModifier (see combat/Combat.ts) keyed on this id.
 */
export interface ElementDef {
  id: string;
  name: string;
  /** Primary VFX tint for UI accents. */
  color: number;
}

/* -------------------------------------------------------------------------- */
/* Spells and grimoires                                                        */
/* -------------------------------------------------------------------------- */

export type SpellSlot = 'primary' | 'skill1' | 'skill2';

export interface SpellContext {
  world: World;
  caster: Player;
  grimoire: GrimoireDef;
  /** World position of the floating grimoire (spells are cast from it). */
  origin: THREE.Vector3;
  /** Normalised aim direction on the XZ plane. */
  direction: THREE.Vector3;
  /** Soft-locked target, if any. */
  target: Entity | null;
  /** Point the caster is aiming at (cursor / target / projected forward). */
  aimPoint: THREE.Vector3;
  /** Position in the primary-attack combo chain (0-based). */
  comboIndex: number;
}

export interface SpellDef {
  id: string;
  name: string;
  description: string;
  /** Inline SVG markup used by the HUD and touch buttons. */
  icon: string;
  cooldown: number;
  /** Seconds between pressing and the spell taking effect. */
  windup: number;
  /** Seconds after release before the caster can act again. */
  recovery: number;
  /** Movement speed multiplier while winding up / recovering. */
  moveMultiplier: number;
  /** Max useful range, used for auto-aim target selection. */
  range: number;
  /** Primary attacks keep firing while the button is held. */
  autoRepeat?: boolean;
  /** Number of steps in a combo chain (primary attacks). */
  combo?: number;
  /** Per-combo-step recovery override. */
  comboRecovery?: number[];
  begin?(ctx: SpellContext): void;
  release(ctx: SpellContext): void;
  cancel?(ctx: SpellContext): void;
}

export interface GrimoireTheme {
  cover: number;
  trim: number;
  pages: number;
  /** Main spell colour. */
  glow: number;
  /** Secondary spell colour (cores, highlights). */
  glowAlt: number;
}

export interface GrimoireDef {
  id: string;
  name: string;
  epithet: string;
  description: string;
  element: string;
  theme: GrimoireTheme;
  spells: Record<SpellSlot, string>;
}

/* -------------------------------------------------------------------------- */
/* Enemies and bosses                                                          */
/* -------------------------------------------------------------------------- */

export interface EnemyDef {
  id: string;
  name: string;
  create(world: World, position: THREE.Vector3): Enemy;
}

export interface BossDef extends EnemyDef {
  title: string;
}

/* -------------------------------------------------------------------------- */
/* Dimensions                                                                  */
/* -------------------------------------------------------------------------- */

export interface DimensionTheme {
  background: number;
  fog: number;
  fogDensity: number;
  ambientSky: number;
  ambientGround: number;
  ambientIntensity: number;
  moonColor: number;
  moonIntensity: number;
  floor: string;
  wall: string;
  candle: number;
  accent: number;
  motes: number;
}

export interface SpawnLegend {
  enemy: string;
  wave: number;
}

export interface DimensionDef {
  id: string;
  name: string;
  subtitle: string;
  /**
   * ASCII layout, one string per row (north at the top). Tile legend:
   *   ' ' void      '#' wall      '.' floor     '@' player start
   *   '+' room gate (seals during an encounter)
   *   '=' boss seal (opens once every encounter room is cleared)
   *   'o' pillar    'S' bookshelf 'c' candelabra 'x' rubble  'B' boss
   * plus enemy markers defined in `spawns`.
   */
  layout: string[];
  spawns: Record<string, SpawnLegend>;
  boss: string;
  theme: DimensionTheme;
  /** Optional display names for encounter rooms, in discovery order. */
  roomNames?: string[];
}

/* -------------------------------------------------------------------------- */
/* Damage                                                                      */
/* -------------------------------------------------------------------------- */

export type Team = 'player' | 'enemy' | 'neutral';

export interface DamageInfo {
  amount: number;
  source: Entity | null;
  element: string;
  /** Knockback impulse (units/second). */
  knockback?: number;
  /** Direction of the hit on the XZ plane; derived from source if absent. */
  direction?: THREE.Vector3;
  /** Freeze-frame on impact for weighty hits (seconds). */
  hitStop?: number;
  /** Camera shake trauma added on hit (0..1). */
  shake?: number;
  /** Bypass the target's stagger resistance. */
  stagger?: boolean;
  /** Where the hit landed, for VFX. */
  point?: THREE.Vector3;
  crit?: boolean;
  tags?: string[];
}

export type DamageModifier = (target: Entity, info: DamageInfo) => void;

export type { Player, Entity, Enemy, World };
