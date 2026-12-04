/**
 * Enemy roster. Enemies share the same three-ability structure as heroes.
 * Male NPC bosses keep to the all-male character rule as well.
 */
import type { EnemyDef } from './types';

const none = (name = 'Feral Will', desc = 'No special trait.') => ({ id: 'none', name, desc });

export const ENEMIES: EnemyDef[] = [
  // ============================================================ Chapter 1 · Verdant Hollow
  {
    id: 'goblin_raider', name: 'Goblin Raider', title: 'Rift-touched Scavenger', race: 'beast', role: 'Warrior',
    base: { hp: 3200, atk: 820, def: 340, spd: 96, crit: 0.05 },
    normal: { name: 'Rusty Chop', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'slash', anim: 'slash', melee: true },
    passive: none(),
    ultimate: { name: 'Frenzy', desc: 'Two wild chops for 120% ATK each.', target: 'single', hits: 2, mult: 1.2, vfx: 'flurry', anim: 'slash', melee: true },
    model: {
      rig: 'humanoid', build: 'small', skin: 0x7fae3a, eyes: 0xffe14a, eyeGlow: true, face: 'fierce', ears: 'goblin',
      hair: { style: 'none', color: 0x000000 },
      helm: { style: 'bandana', color: 0xa83a2a },
      torso: { style: 'rags', color: 0x7a5a3a, trim: 0x4a3a2a },
      shoulders: { style: 'round', color: 0x6a6a70 },
      arms: { color: 0x7fae3a }, legs: { color: 0x5a4a32, boots: 0x3a2a1a }, belt: 0x3a2a1a,
      weaponR: { type: 'club', color: 0x6b4a2b, accent: 0x8a8a90 },
      glow: 0xffe14a,
    },
  },
  {
    id: 'goblin_shaman', name: 'Goblin Hexer', title: 'Mud-totem Shaman', race: 'beast', role: 'Support',
    base: { hp: 2600, atk: 900, def: 300, spd: 100, crit: 0.05 },
    normal: { name: 'Mud Bolt', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'bolt', anim: 'cast' },
    passive: none('Totem Ward', 'No special trait.'),
    ultimate: { name: 'Hex Totem', desc: 'Heals all allies for 120% ATK.', target: 'none', mult: 0, effects: [{ type: 'heal', target: 'allAllies', value: 1.2, scale: 'casterAtk' }], vfx: 'healWave', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'small', skin: 0x6f9e3a, eyes: 0x9df07a, eyeGlow: true, face: 'fierce', ears: 'goblin',
      hair: { style: 'wild', color: 0xd8d0b0 },
      torso: { style: 'robe', color: 0x5a4a6a, trim: 0x9df07a }, shoulders: { style: 'skull', color: 0xe8e0c8 },
      arms: { color: 0x6f9e3a }, legs: { color: 0x5a4a6a, boots: 0x3a2a1a, skirt: 0x5a4a6a },
      weaponR: { type: 'staff', color: 0x6b4a2b, accent: 0xe8e0c8, glow: 0x9df07a },
      glow: 0x9df07a, extras: ['beads'],
    },
  },
  {
    id: 'thornback_wolf', name: 'Thornback Wolf', title: 'Hollow Prowler', race: 'beast', role: 'Assassin',
    base: { hp: 2800, atk: 900, def: 300, spd: 112, crit: 0.1 },
    normal: { name: 'Savage Bite', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'bite', anim: 'bite', melee: true },
    passive: none('Pack Hunter', 'No special trait.'),
    ultimate: { name: 'Pack Howl', desc: '90% ATK to all enemies.', target: 'allEnemies', mult: 0.9, vfx: 'roar', anim: 'bite' },
    model: { rig: 'quadruped', kind: 'wolf', body: 0x5a5560, belly: 0x9a94a0, accent: 0x6fbf4a, eyes: 0xffe14a, glow: 0xffe14a },
  },
  {
    id: 'bandit_cutthroat', name: 'Bandit Cutthroat', title: 'Highway Knife', race: 'human', role: 'Assassin',
    base: { hp: 2700, atk: 940, def: 300, spd: 110, crit: 0.15 },
    normal: { name: 'Backstab', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'slash', anim: 'slash', melee: true },
    passive: none(),
    ultimate: { name: 'Smoke Ambush', desc: 'Three strikes on random enemies for 90% ATK.', target: 'random', hits: 3, mult: 0.9, vfx: 'flurry', anim: 'spin' },
    model: {
      rig: 'humanoid', build: 'slim', skin: 0xd8a882, eyes: 0x222222, face: 'stern',
      hair: { style: 'short', color: 0x3a2a1a },
      helm: { style: 'hood', color: 0x4a4a3a, trim: 0x7a2a2a },
      torso: { style: 'leather', color: 0x5a4a3a, trim: 0x7a2a2a }, shoulders: { style: 'round', color: 0x4a3a2a },
      arms: { color: 0x5a4a3a }, legs: { color: 0x3a3a32, boots: 0x2a2a22 }, belt: 0x2a2a22,
      weaponR: { type: 'dagger', color: 0xc0c8d0, accent: 0x3a2a1a }, weaponL: { type: 'dagger', color: 0xc0c8d0, accent: 0x3a2a1a },
      glow: 0xff6a4a, extras: ['mask'],
    },
  },
  {
    id: 'grimmaw', name: 'Grimmaw', title: 'the Rift-Maddened Alpha', race: 'beast', role: 'Warrior', isBoss: true, scale: 1.7,
    base: { hp: 24000, atk: 1100, def: 520, spd: 102, crit: 0.1 },
    normal: { name: 'Rending Maw', desc: '120% ATK to one target.', target: 'single', mult: 1.2, vfx: 'bite', anim: 'bite', melee: true },
    passive: { id: 'alpha_rage', name: "Alpha's Rage", desc: 'Gains +30% ATK while below 50% HP.' },
    ultimate: { name: 'Rift-Maddened Howl', desc: '150% ATK to all enemies; gains +20% ATK (2 turns).', target: 'allEnemies', mult: 1.5, effects: [{ type: 'buff', target: 'self', stat: 'atk', value: 0.2, turns: 2 }], vfx: 'roar', anim: 'bite' },
    model: { rig: 'quadruped', kind: 'wolf', body: 0x3a3442, belly: 0x6a6070, accent: 0xff58d2, eyes: 0xff58d2, horns: 0xd8d0c0, armor: 0x5a5560, glow: 0xff58d2 },
  },

  // ============================================================ Chapter 2 · Cinderfang Peaks
  {
    id: 'ember_wyrmling', name: 'Ember Wyrmling', title: 'Cinderfang Hatchling', race: 'dragon', role: 'Mage',
    base: { hp: 2900, atk: 950, def: 320, spd: 104, crit: 0.08 },
    normal: { name: 'Ember Spit', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'fireSpit', anim: 'bite' },
    passive: none(),
    ultimate: { name: 'Flame Burst', desc: '100% ATK to all enemies and Burn (20% ATK, 2 turns).', target: 'allEnemies', mult: 1.0, effects: [{ type: 'burn', target: 'hitTargets', value: 0.2, turns: 2 }], vfx: 'breath', anim: 'bite' },
    model: { rig: 'quadruped', kind: 'drake', body: 0xd0603a, belly: 0xf0c070, accent: 0x7a2a1a, eyes: 0xffe14a, horns: 0xf0e0c0, wings: 0xa04030, glow: 0xffa040, size: 0.85 },
  },
  {
    id: 'kobold_flamecaller', name: 'Kobold Flamecaller', title: 'Ash Cult Adept', race: 'dragon', role: 'Mage',
    base: { hp: 2600, atk: 1000, def: 290, spd: 100, crit: 0.08 },
    normal: { name: 'Firebolt', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'fireSpit', anim: 'cast' },
    passive: none(),
    ultimate: { name: 'Fireball', desc: '200% ATK to one target and 50% to its row.', target: 'single', mult: 2.0, splash: 0.5, vfx: 'meteor', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'small', skin: 0xc8683a, eyes: 0xffe14a, eyeGlow: true, face: 'fierce', snout: 'dragon',
      horns: { style: 'dragon', color: 0xe8d8b8 }, hair: { style: 'none', color: 0 },
      torso: { style: 'robe', color: 0x6a2a2a, trim: 0xffa040 }, arms: { color: 0xc8683a },
      legs: { color: 0x6a2a2a, boots: 0x3a2a1a, skirt: 0x6a2a2a }, tail: { style: 'dragon', color: 0xc8683a },
      weaponR: { type: 'staff', color: 0x3a2a20, accent: 0xffa040, glow: 0xff6a20 },
      glow: 0xffa040,
    },
  },
  {
    id: 'magma_brute', name: 'Magma Brute', title: 'Forge-born Hulk', race: 'dragon', role: 'Guardian',
    base: { hp: 5200, atk: 900, def: 560, spd: 86, crit: 0.05 },
    normal: { name: 'Magma Fist', desc: '110% ATK to one target.', target: 'single', mult: 1.1, vfx: 'smash', anim: 'smash', melee: true },
    passive: none('Molten Core', 'No special trait.'),
    ultimate: { name: 'Eruption', desc: '170% ATK to the enemy front row.', target: 'frontRow', mult: 1.7, vfx: 'quake', anim: 'smash' },
    model: {
      rig: 'humanoid', build: 'hulk', skin: 0x3a3230, eyes: 0xffa040, eyeGlow: true, face: 'fierce',
      hair: { style: 'none', color: 0 }, horns: { style: 'ram', color: 0x2a2220 },
      torso: { style: 'bare', color: 0x3a3230, trim: 0x2a2220 }, shoulders: { style: 'spiked', color: 0x2a2220, trim: 0xff6a20 },
      arms: { color: 0x3a3230, gauntlet: 0x2a2220 }, legs: { color: 0x2a2220, boots: 0x1a1210 },
      glow: 0xff7a20, extras: ['lavaCracks', 'chains'],
    },
  },
  {
    id: 'pyraxis', name: 'Pyraxis', title: 'the Ashen Tyrant', race: 'dragon', role: 'Warrior', isBoss: true, scale: 1.8,
    base: { hp: 27000, atk: 1180, def: 600, spd: 98, crit: 0.1 },
    normal: { name: 'Tyrant Claw', desc: '120% ATK to one target.', target: 'single', mult: 1.2, vfx: 'claw', anim: 'claw', melee: true },
    passive: { id: 'ash_scales', name: 'Scales of Ash', desc: 'Takes 20% less damage.' },
    ultimate: { name: 'Ashen Cataclysm', desc: '160% ATK to all enemies and Burn (30% ATK, 2 turns).', target: 'allEnemies', mult: 1.6, effects: [{ type: 'burn', target: 'hitTargets', value: 0.3, turns: 2 }], vfx: 'breath', anim: 'bite' },
    model: { rig: 'quadruped', kind: 'drake', body: 0x4a2a2a, belly: 0xd08a4a, accent: 0xff6a20, eyes: 0xffe14a, horns: 0x1a1210, wings: 0x6a2a20, armor: 0x2a2220, glow: 0xff7a20 },
  },

  // ============================================================ Chapter 3 · Gloamfen Marsh
  {
    id: 'marsh_wisp', name: 'Marsh Wisp', title: 'Lost Light', race: 'ghost', role: 'Mage',
    base: { hp: 2500, atk: 980, def: 280, spd: 110, crit: 0.08 },
    normal: { name: 'Will-o\'-Flicker', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'bolt', anim: 'cast' },
    passive: none(),
    ultimate: { name: 'Luring Glow', desc: '90% ATK to all enemies and drains 20 energy.', target: 'allEnemies', mult: 0.9, effects: [{ type: 'energy', target: 'hitTargets', value: -20 }], vfx: 'drain', anim: 'cast' },
    model: { rig: 'floater', kind: 'wisp', body: 0x59d6e0, accent: 0x1e5a6a, glow: 0xb9f7ff },
  },
  {
    id: 'drowned_sailor', name: 'Drowned Sailor', title: 'Bound to the Fen', race: 'ghost', role: 'Warrior',
    base: { hp: 3300, atk: 880, def: 380, spd: 95, crit: 0.06 },
    normal: { name: 'Rotted Cutlass', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'slash', anim: 'slash', melee: true },
    passive: none(),
    ultimate: { name: 'Undertow', desc: 'Three strikes on random enemies for 90% ATK.', target: 'random', hits: 3, mult: 0.9, vfx: 'tide', anim: 'spin' },
    model: {
      rig: 'humanoid', build: 'normal', skin: 0xb8d0c8, eyes: 0x59f0ff, eyeGlow: true, face: 'skull',
      hair: { style: 'none', color: 0 }, helm: { style: 'tricorn', color: 0x2a3038, trim: 0xb89a5a },
      torso: { style: 'rags', color: 0x3a4a52, trim: 0xb89a5a }, arms: { color: 0xb8d0c8 },
      legs: { color: 0x2a3a42, boots: 0x1a2228 }, belt: 0x5a4a2a, ghostly: true,
      weaponR: { type: 'cutlass', color: 0x8a9a9a, accent: 0xb89a5a, glow: 0x59f0ff },
      glow: 0x59f0ff, extras: ['bones'],
    },
  },
  {
    id: 'bog_shade', name: 'Bog Shade', title: 'Weeping Specter', race: 'ghost', role: 'Support',
    base: { hp: 2700, atk: 930, def: 300, spd: 102, crit: 0.05 },
    normal: { name: 'Chill Touch', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'shadowBolt', anim: 'cast' },
    passive: none(),
    ultimate: { name: 'Wailing Fog', desc: '110% ATK to all enemies and lowers their ATK by 15% (2 turns).', target: 'allEnemies', mult: 1.1, effects: [{ type: 'debuff', target: 'hitTargets', stat: 'atk', value: 0.15, turns: 2 }], vfx: 'nova', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'slim', skin: 0x9ab8c0, eyes: 0xb9f7ff, eyeGlow: true, face: 'none',
      helm: { style: 'hood', color: 0x2a3a4a, trim: 0x59d6e0 }, torso: { style: 'robe', color: 0x2a3a4a, trim: 0x59d6e0 },
      arms: { color: 0x2a3a4a }, legs: { color: 0x2a3a4a, boots: 0x2a3a4a }, ghostly: true,
      cape: { color: 0x1a2a3a, tattered: true, long: true }, weaponL: { type: 'lantern', color: 0x3a3a40, glow: 0x9ff8ff },
      glow: 0xb9f7ff,
    },
  },
  {
    id: 'drowned_bishop', name: 'The Drowned Bishop', title: 'Shepherd of the Sunken Bell', race: 'ghost', role: 'Mage', isBoss: true, scale: 1.65,
    base: { hp: 26000, atk: 1200, def: 560, spd: 100, crit: 0.08 },
    normal: { name: 'Censer Strike', desc: '120% ATK to one target.', target: 'single', mult: 1.2, vfx: 'shadowBolt', anim: 'cast' },
    passive: { id: 'tolling_bell', name: 'Tolling Bell', desc: 'Regenerates 4% max HP at the start of each turn.' },
    ultimate: { name: 'Requiem Tide', desc: '160% ATK to all enemies and heals himself for 10% max HP.', target: 'allEnemies', mult: 1.6, effects: [{ type: 'heal', target: 'self', value: 0.1, scale: 'targetMaxHp' }], vfx: 'tide', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'broad', skin: 0xa8c0c0, eyes: 0x59f0ff, eyeGlow: true, face: 'skull',
      helm: { style: 'wizard', color: 0x2a4048, trim: 0xd8c070 }, torso: { style: 'robe', color: 0x2a4048, trim: 0xd8c070, accent: 0x59d6e0 },
      shoulders: { style: 'round', color: 0xd8c070 }, arms: { color: 0x2a4048 }, legs: { color: 0x2a4048, boots: 0x2a4048 },
      cape: { color: 0x1a2a30, inner: 0x59d6e0, tattered: true, long: true }, ghostly: true,
      weaponR: { type: 'staff', color: 0x5a5040, accent: 0xd8c070, glow: 0x59f0ff }, weaponL: { type: 'lantern', color: 0x5a5040, glow: 0x9ff8ff },
      glow: 0x59f0ff, extras: ['chains'],
    },
  },

  // ============================================================ Chapter 4 · Twilight Cathedral
  {
    id: 'radiant_sentinel', name: 'Radiant Sentinel', title: 'Gilded Construct', race: 'light', role: 'Guardian',
    base: { hp: 5400, atk: 880, def: 600, spd: 88, crit: 0.05 },
    normal: { name: 'Gilded Halberd', desc: '110% ATK to one target.', target: 'single', mult: 1.1, vfx: 'thrust', anim: 'thrust', melee: true },
    passive: none('Hallowed Frame', 'No special trait.'),
    ultimate: { name: 'Sanctify', desc: 'Shields all allies for 15% of its max HP (2 turns).', target: 'none', mult: 0, effects: [{ type: 'shield', target: 'allAllies', value: 0.15, scale: 'casterMaxHp', turns: 2 }], vfx: 'aegis', anim: 'smash' },
    model: {
      rig: 'humanoid', build: 'broad', skin: 0xe8dcb0, eyes: 0xfff0a0, eyeGlow: true, face: 'none',
      helm: { style: 'knight', color: 0xe8d8a0, trim: 0xffffff }, torso: { style: 'plate', color: 0xe8d8a0, trim: 0xffffff, accent: 0xfff0a0 },
      shoulders: { style: 'plate', color: 0xe8d8a0, trim: 0xffffff }, arms: { color: 0xc8b880, gauntlet: 0xe8d8a0 },
      legs: { color: 0xc8b880, boots: 0xe8d8a0 }, weaponR: { type: 'halberd', color: 0xf2c14e, accent: 0xffffff, glow: 0xfff0a0 },
      glow: 0xfff0a0, extras: ['gem'],
    },
  },
  {
    id: 'zealot_templar', name: 'Zealot Templar', title: 'Blinded by Dawn', race: 'light', role: 'Warrior',
    base: { hp: 3400, atk: 1000, def: 400, spd: 100, crit: 0.1 },
    normal: { name: 'Zealous Blade', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'slash', anim: 'slash', melee: true },
    passive: none(),
    ultimate: { name: 'Purge', desc: '240% ATK to one target.', target: 'single', mult: 2.4, vfx: 'judgment', anim: 'smash', melee: true },
    model: {
      rig: 'humanoid', build: 'normal', skin: 0xf0d0b0, eyes: 0xfff0a0, eyeGlow: true, face: 'stern',
      helm: { style: 'kabuto', color: 0xf4f2ea, trim: 0xf2c14e }, torso: { style: 'plate', color: 0xf4f2ea, trim: 0xb02a2a },
      shoulders: { style: 'round', color: 0xf2c14e }, arms: { color: 0xd8d0c0, gauntlet: 0xf4f2ea },
      legs: { color: 0xd8d0c0, boots: 0x8a7a5a }, cape: { color: 0xb02a2a, inner: 0xf4f2ea },
      weaponR: { type: 'greatsword', color: 0xf4f2ea, accent: 0xf2c14e, glow: 0xfff0a0 },
      glow: 0xfff0a0,
    },
  },
  {
    id: 'shadow_cultist', name: 'Shadow Cultist', title: 'Voice of Dusk', race: 'dark', role: 'Mage',
    base: { hp: 2700, atk: 1020, def: 300, spd: 104, crit: 0.08 },
    normal: { name: 'Shadow Bolt', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'shadowBolt', anim: 'cast' },
    passive: none(),
    ultimate: { name: 'Dark Pact', desc: '110% ATK to all enemies and lowers DEF by 20% (2 turns).', target: 'allEnemies', mult: 1.1, effects: [{ type: 'debuff', target: 'hitTargets', stat: 'def', value: 0.2, turns: 2 }], vfx: 'nova', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'slim', skin: 0xa898b0, eyes: 0xc07bff, eyeGlow: true, face: 'none',
      helm: { style: 'hood', color: 0x1a1424, trim: 0xa46cf5 }, torso: { style: 'robe', color: 0x1a1424, trim: 0xa46cf5 },
      arms: { color: 0x1a1424 }, legs: { color: 0x1a1424, boots: 0x120e18, skirt: 0x1a1424 },
      weaponR: { type: 'tome', color: 0x3a1a3a, accent: 0xa46cf5, glow: 0xc07bff }, glow: 0xc07bff, extras: ['mask'],
    },
  },
  {
    id: 'gargoyle', name: 'Dusk Gargoyle', title: 'Spire Watcher', race: 'dark', role: 'Guardian',
    base: { hp: 4600, atk: 900, def: 540, spd: 92, crit: 0.05 },
    normal: { name: 'Stone Talon', desc: '105% ATK to one target.', target: 'single', mult: 1.05, vfx: 'claw', anim: 'claw', melee: true },
    passive: none(),
    ultimate: { name: 'Petrifying Gaze', desc: '150% ATK to one target with a 60% chance to Stun (1 turn).', target: 'single', mult: 1.5, effects: [{ type: 'stun', target: 'primaryTarget', turns: 1, chance: 0.6 }], vfx: 'beam', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'broad', skin: 0x6a6670, eyes: 0xc07bff, eyeGlow: true, face: 'fierce',
      horns: { style: 'ram', color: 0x4a4650 }, hair: { style: 'none', color: 0 }, ears: 'goblin',
      torso: { style: 'bare', color: 0x6a6670 }, arms: { color: 0x6a6670 }, legs: { color: 0x5a5660, boots: 0x4a4650 },
      wings: { style: 'bat', color: 0x5a5660, tip: 0x3a3640 }, tail: { style: 'dragon', color: 0x5a5660 },
      weaponR: { type: 'claws', color: 0x3a3640 }, weaponL: { type: 'claws', color: 0x3a3640 }, glow: 0xc07bff,
    },
  },
  {
    id: 'archon_luxmorte', name: 'Archon Luxmorte', title: 'the Twin-Haloed', race: 'dark', role: 'Mage', isBoss: true, scale: 1.65,
    base: { hp: 28000, atk: 1240, def: 580, spd: 104, crit: 0.1 },
    normal: { name: 'Twilight Scythe', desc: '120% ATK to one target.', target: 'single', mult: 1.2, vfx: 'scythe', anim: 'slash', melee: true },
    passive: { id: 'twin_halo', name: 'Twin Halo', desc: 'Takes 20% less damage while above 50% HP.' },
    ultimate: { name: 'Dusk Requiem', desc: '170% ATK to all enemies and lowers DEF by 20% (2 turns).', target: 'allEnemies', mult: 1.7, effects: [{ type: 'debuff', target: 'hitTargets', stat: 'def', value: 0.2, turns: 2 }], vfx: 'eclipse', anim: 'spin' },
    model: {
      rig: 'humanoid', build: 'broad', skin: 0xd8c8e0, eyes: 0xfff0a0, eyeGlow: true, face: 'stern',
      hair: { style: 'long', color: 0xf4f0ff }, helm: { style: 'halo', color: 0xc07bff },
      torso: { style: 'plate', color: 0x2a1d36, trim: 0xf2c14e, accent: 0xc07bff }, shoulders: { style: 'feather', color: 0x1a1424, trim: 0xf2c14e },
      arms: { color: 0x2a1d36, gauntlet: 0xf2c14e }, legs: { color: 0x2a1d36, boots: 0xf2c14e, skirt: 0x2a1d36 },
      wings: { style: 'feather', color: 0x2a1d36, tip: 0xf2c14e }, cape: { color: 0x1a1424, inner: 0xf2c14e, long: true },
      weaponR: { type: 'scythe', color: 0x1a1424, accent: 0xf2c14e, glow: 0xc07bff, scale: 1.2 },
      glow: 0xc07bff,
    },
  },

  // ============================================================ Chapter 5 · The Hollow Rift
  {
    id: 'rift_stalker', name: 'Rift Stalker', title: 'Phase Hunter', race: 'dimension', role: 'Assassin',
    base: { hp: 3000, atk: 1050, def: 340, spd: 114, crit: 0.15 },
    normal: { name: 'Phase Cut', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'riftSlash', anim: 'slash', melee: true },
    passive: none(),
    ultimate: { name: 'Blink Storm', desc: 'Four strikes on random enemies for 80% ATK.', target: 'random', hits: 4, mult: 0.8, vfx: 'flurry', anim: 'spin' },
    model: {
      rig: 'humanoid', build: 'slim', skin: 0x3a2a5a, eyes: 0xff58d2, eyeGlow: true, face: 'none',
      helm: { style: 'hood', color: 0x1a1430, trim: 0xff58d2 }, torso: { style: 'leather', color: 0x1a1430, trim: 0x7ff3ff },
      shoulders: { style: 'crystal', color: 0xff58d2 }, arms: { color: 0x1a1430 }, legs: { color: 0x1a1430, boots: 0x120e20 },
      weaponR: { type: 'riftblade', color: 0x7ff3ff, glow: 0xff58d2 }, weaponL: { type: 'dagger', color: 0x7ff3ff, glow: 0xff58d2 },
      glow: 0xff58d2, cape: { color: 0x120e20, tattered: true },
    },
  },
  {
    id: 'void_eye', name: 'Void Eye', title: 'Watcher Between', race: 'dimension', role: 'Mage',
    base: { hp: 2800, atk: 1060, def: 300, spd: 106, crit: 0.08 },
    normal: { name: 'Gaze Beam', desc: '100% ATK to one target.', target: 'single', mult: 1.0, vfx: 'beam', anim: 'cast' },
    passive: none(),
    ultimate: { name: 'Null Stare', desc: '110% ATK to all enemies and drains 30 energy.', target: 'allEnemies', mult: 1.1, effects: [{ type: 'energy', target: 'hitTargets', value: -30 }], vfx: 'drain', anim: 'cast' },
    model: { rig: 'floater', kind: 'eye', body: 0x2a1a4a, accent: 0xff58d2, glow: 0x7ff3ff },
  },
  {
    id: 'shardling_golem', name: 'Shardling Golem', title: 'Prism Colossus', race: 'dimension', role: 'Guardian',
    base: { hp: 5400, atk: 920, def: 580, spd: 86, crit: 0.05 },
    normal: { name: 'Prism Slam', desc: '110% ATK to one target.', target: 'single', mult: 1.1, vfx: 'smash', anim: 'smash', melee: true },
    passive: none(),
    ultimate: { name: 'Crystal Quake', desc: '160% ATK to the enemy front row with a 40% chance to Stun.', target: 'frontRow', mult: 1.6, effects: [{ type: 'stun', target: 'hitTargets', turns: 1, chance: 0.4 }], vfx: 'quake', anim: 'smash' },
    model: {
      rig: 'humanoid', build: 'hulk', skin: 0x4a3a7a, eyes: 0x7ff3ff, eyeGlow: true, face: 'none',
      horns: { style: 'crystal', color: 0x7ff3ff }, hair: { style: 'none', color: 0 },
      torso: { style: 'bare', color: 0x4a3a7a }, shoulders: { style: 'crystal', color: 0xff58d2 },
      arms: { color: 0x4a3a7a, gauntlet: 0x7ff3ff }, legs: { color: 0x3a2a6a, boots: 0x2a1a5a },
      glow: 0x7ff3ff, shards: 0xff58d2, extras: ['gem'],
    },
  },
  {
    id: 'malzareth', name: 'Malzareth', title: 'the Hollow King', race: 'dimension', role: 'Warrior', isBoss: true, scale: 1.75,
    base: { hp: 27000, atk: 1180, def: 600, spd: 106, crit: 0.12 },
    normal: { name: 'Hollow Edge', desc: '125% ATK to one target.', target: 'single', mult: 1.25, vfx: 'riftSlash', anim: 'slash', melee: true },
    passive: { id: 'crown_of_nothing', name: 'Crown of Nothing', desc: 'Gains +5% ATK at the start of each of his turns (max +25%).' },
    ultimate: { name: 'Sigil Devourer', desc: '190% ATK to all enemies and drains 30 energy.', target: 'allEnemies', mult: 1.9, effects: [{ type: 'energy', target: 'hitTargets', value: -30 }], vfx: 'singularity', anim: 'cast' },
    model: {
      rig: 'humanoid', build: 'broad', skin: 0x2a2040, eyes: 0xff58d2, eyeGlow: true, face: 'none',
      helm: { style: 'crown', color: 0x1a1430, trim: 0xff58d2 }, horns: { style: 'crystal', color: 0x7ff3ff },
      torso: { style: 'plate', color: 0x1a1430, trim: 0xff58d2, accent: 0x7ff3ff }, shoulders: { style: 'spiked', color: 0x1a1430, trim: 0x7ff3ff },
      arms: { color: 0x1a1430, gauntlet: 0x2a2048 }, legs: { color: 0x1a1430, boots: 0x2a2048 },
      cape: { color: 0x0e0a1a, inner: 0xff58d2, long: true, tattered: true },
      weaponR: { type: 'greatsword', color: 0x120e20, accent: 0xff58d2, glow: 0x7ff3ff, scale: 1.2 },
      shards: 0x7ff3ff, glow: 0xff58d2,
    },
  },
];

export const ENEMY_MAP: Record<string, EnemyDef> = Object.fromEntries(ENEMIES.map((e) => [e.id, e]));

export function getEnemy(id: string): EnemyDef {
  const e = ENEMY_MAP[id];
  if (!e) throw new Error(`Unknown enemy ${id}`);
  return e;
}
