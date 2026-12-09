// Shared type definitions for Dungeon Overlord.
// Coordinates: the dungeon is a grid of W x H tiles. Tile (x, y) has its centre at
// world (x + 0.5, 0, y + 0.5): grid x -> world X, grid y -> world Z, Y is up.

export type ResKey = 'gold' | 'mana' | 'crystal' | 'soul';
export type Resources = Record<ResKey, number>;
export type Cost = Partial<Resources>;

export type Race = 'undead' | 'demon' | 'construct' | 'slime' | 'beast' | 'dragon';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic';

export type SpeciesId =
  | 'skeleton' | 'deathknight' | 'lich'
  | 'imp' | 'hellhound' | 'archdemon'
  | 'stonegolem' | 'gargoyle' | 'irongolem'
  | 'acidslime' | 'poisonslime' | 'kingslime'
  | 'direwolf' | 'minotaur' | 'chimera'
  | 'wyvern' | 'drake' | 'ancientdragon';

/** Temporary combat-only creatures (summoned during a raid). */
export type SummonId = 'thrall' | 'slimeling' | 'royalslime';

export type AdvClass = 'knight' | 'warrior' | 'assassin' | 'archer' | 'mage' | 'priest' | 'paladin' | 'rogue';
export type AdvVariant = 'normal' | 'elite' | 'hero';

export type TrapType = 'spike' | 'poison' | 'flame' | 'frost' | 'lightning' | 'gravity' | 'curse' | 'healing';

export type RoomType =
  | 'treasury' | 'manachamber' | 'crystalmine' | 'workshop'
  | 'summoning' | 'training' | 'evolution' | 'library'
  | 'guardian' | 'trapcorridor' | 'boss' | 'core';

export type StatusType =
  | 'burn' | 'poison' | 'freeze' | 'slow' | 'stun' | 'curse' | 'armorbreak' | 'silence'
  | 'shield' | 'haste' | 'fortify' | 'taunt' | 'stealth' | 'rage' | 'stone';

export type DamageType = 'phys' | 'magic' | 'true';

export type Role = 'tank' | 'melee' | 'ranged' | 'caster' | 'support' | 'assassin';

export interface Stats {
  hp: number;
  mana: number;   // mana needed to cast the active skill
  patk: number;
  matk: number;
  pdef: number;
  mres: number;
  aspd: number;   // attacks per second
  move: number;   // tiles per second
  range: number;  // tiles
  crit: number;   // 0..1
}

export interface SkillInfo { id: string; name: string; desc: string }

export interface SpeciesDef {
  id: SpeciesId;
  name: string;
  race: Race;
  rarity: Rarity;
  role: Role;
  base: Stats;
  flying?: boolean;
  /** visual/physical size, 1 = normal humanoid */
  size: number;
  skill: SkillInfo;
  passive: SkillInfo;
  evoPerk: SkillInfo;
  evoNames: [string, string];
  /** short Thai description of how to use it */
  tip: string;
  lore: string;
}

export interface AdvClassDef {
  id: AdvClass;
  name: string;
  thai: string;
  role: Role;
  base: Stats;
  skill: SkillInfo;
  passive: SkillInfo;
  /** first wave this class can appear */
  firstWave: number;
  /** party budget cost */
  cost: number;
}

export interface HeroDef { cls: AdvClass; name: string; title: string }

export interface TrapDef {
  id: TrapType;
  name: string;
  thai: string;
  desc: string;
  cost: number;           // gold
  unlock: number;         // core level
  cooldown: number;       // seconds
  radius: number;         // trigger / effect radius in tiles
  power: number;          // base damage / heal % / magnitude
  dmgType: DamageType;
  color: number;
}

export interface RoomDef {
  type: RoomType;
  name: string;
  thai: string;
  category: 'economy' | 'monster' | 'defense' | 'core';
  w: number;
  h: number;
  cost: Cost;
  unlock: number;
  maxCount: number;
  desc: string;
  /** describe the effect at a given level */
  effect: (lvl: number) => string;
  color: string;
}

export interface CoreLevelDef {
  level: number;
  name: string;
  thai: string;
  hp: number;
  cost: Cost;          // cost to reach this level from the previous one
  bounds: [number, number]; // half extents (hx, hy) around the map centre
  deploy: number;      // base monster deploy cap
  traps: number;       // base trap cap
  maxRarity: Rarity;
  roomMaxLevel: number;
  difficulty: number;  // adventurer stat multiplier added by this core level
  unlockText: string[];
  color: number;
}

export type ResearchBranch = 'infra' | 'prod' | 'monster' | 'trap' | 'dark' | 'core';

export interface ResearchDef {
  id: string;
  branch: ResearchBranch;
  tier: number; // 1..5
  name: string;
  thai: string;
  desc: string;
  cost: Cost;
}

// ---------- persistent state ----------

export const Tile = { Rock: 0, Floor: 1, Bedrock: 2 } as const;

export interface RoomInst {
  id: number;
  type: RoomType;
  x: number; // top-left tile
  y: number;
  w: number;
  h: number;
  level: number;
}

export interface DoorInst { id: number; x: number; y: number; level: number }

export interface TrapInst { id: number; type: TrapType; x: number; y: number; level: number }

export interface MonsterInst {
  id: number;
  species: SpeciesId;
  level: number;
  xp: number;
  tier: number;             // 0 base, 1 evolved, 2 ascended
  ranks: { vit: number; pow: number; grd: number };
  skillLv: number;          // 1..5
  post: { x: number; y: number } | null; // deployed tile
  boss: number | null;      // boss room id
  kills: number;
}

export interface GameStats {
  kills: number;
  wins: number;
  losses: number;
  heroesSlain: number;
  playSeconds: number;
  monstersSummoned: number;
}

export interface GameState {
  version: number;
  savedAt: number;
  seed: number;
  wave: number;           // the next wave to fight (1-based)
  bestWave: number;
  coreLevel: number;      // 1..6
  res: Resources;
  tiles: number[];        // Tile values, W*H
  rooms: RoomInst[];
  doors: DoorInst[];
  traps: TrapInst[];
  monsters: MonsterInst[];
  research: string[];
  nextId: number;
  stats: GameStats;
  tutorial: number;       // index of the current tutorial objective, -1 = done
  lastResult: null | { wave: number; won: boolean };
  /** consecutive defeats on the current wave: raiders come back wounded */
  retry: number;
}

export interface Settings {
  music: number;  // 0..1
  sfx: number;    // 0..1
  quality: 'low' | 'medium' | 'high';
  damageNumbers: boolean;
  showPath: boolean;
  shake: boolean;
}
