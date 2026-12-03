import type { ActiveSkillDef, EnemyDef, PassiveSkillDef, SkillSet } from '../../core/types';

/**
 * TEMPORARY test enemies with placeholder models. Numbers are in
 * `src/data/balance/testBalance.ts`.
 */

function strike(name: string, style: ActiveSkillDef['style']): ActiveSkillDef {
  return {
    name,
    description: 'โจมตีเป้าหมาย 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
    style,
    effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
  };
}

function burst(name: string): ActiveSkillDef {
  return {
    name,
    description: 'โจมตีศัตรูทั้งหมด สร้างความเสียหาย {power}% ของ ATK',
    style: 'magic',
    effects: [{ kind: 'damage', target: 'enemy-all', power: 'power' }],
  };
}

const regen: PassiveSkillDef = {
  name: 'Regrowth',
  description: 'เริ่มเทิร์นของตัวเอง: ฟื้นฟู HP {heal}% ของ HP สูงสุด',
  trigger: 'turn-start',
  effects: [{ kind: 'heal', target: 'self', percentMaxHp: 'heal' }],
};

const toughSkin: PassiveSkillDef = {
  name: 'Tough Skin',
  description: 'เริ่มการต่อสู้: DEF เพิ่มขึ้น {def}%',
  trigger: 'battle-start',
  effects: [{ kind: 'buff', target: 'self', stat: 'def', percent: 'def' }],
};

const quick: PassiveSkillDef = {
  name: 'Flicker',
  description: 'เริ่มการต่อสู้: SPD เพิ่มขึ้น {spd}%',
  trigger: 'battle-start',
  effects: [{ kind: 'buff', target: 'self', stat: 'spd', percent: 'spd' }],
};

const rage: PassiveSkillDef = {
  name: 'Rising Fury',
  description: 'หลังโจมตีปกติ: ATK เพิ่มขึ้น {atk}% เป็นเวลา {turns} เทิร์น',
  trigger: 'after-attack',
  effects: [{ kind: 'buff', target: 'self', stat: 'atk', percent: 'atk', turns: 'turns' }],
};

function kit(normal: ActiveSkillDef, passive: PassiveSkillDef, ultimate: ActiveSkillDef): SkillSet {
  return { normal, passive, ultimate };
}

export const PLACEHOLDER_ENEMIES: EnemyDef[] = [
  {
    id: 'foe_moss_slime',
    name: 'Moss Slime',
    race: 'beast',
    placeholder: true,
    model: { kind: 'placeholder', body: 'blob', skin: '#a8e6b4', hair: '#7fd19a', outfit: '#a8e6b4', accent: '#ffd36e', eyes: '#2f5d3a', eyeStyle: 'dot' },
    skills: kit(strike('Bounce', 'melee'), regen, strike('Mega Bounce', 'melee')),
  },
  {
    id: 'foe_thorn_pup',
    name: 'Thorn Pup',
    race: 'beast',
    placeholder: true,
    model: { kind: 'placeholder', body: 'chibi', skin: '#f2d2b0', hair: '#c79a6a', outfit: '#9cc98a', accent: '#f0a060', eyes: '#6a3d1e', eyeStyle: 'angry', hairStyle: 'spiky', prop: 'claw' },
    skills: kit(strike('Nibble', 'melee'), rage, strike('Thorn Rush', 'melee')),
  },
  {
    id: 'foe_wisp',
    name: 'Lantern Wisp',
    race: 'ghost',
    placeholder: true,
    model: { kind: 'placeholder', body: 'floater', skin: '#e4e7ff', hair: '#c3c8ff', outfit: '#e4e7ff', accent: '#9fd8ff', eyes: '#3d3f8a', eyeStyle: 'dot', prop: 'lantern' },
    skills: kit(strike('Chill Touch', 'magic'), quick, burst('Will-o-Storm')),
  },
  {
    id: 'foe_drakeling',
    name: 'Drakeling',
    race: 'dragon',
    placeholder: true,
    model: { kind: 'placeholder', body: 'blob', skin: '#ffb0a0', hair: '#ff8f7a', outfit: '#ffb0a0', accent: '#ffe09a', eyes: '#7a2a20', eyeStyle: 'angry' },
    skills: kit(strike('Tail Whip', 'melee'), toughSkin, burst('Cinder Breath')),
  },
  {
    id: 'foe_bandit',
    name: 'Hooded Bandit',
    race: 'human',
    placeholder: true,
    model: { kind: 'placeholder', body: 'chibi', skin: '#ffe1cc', hair: '#8a7a9a', outfit: '#9a8fb8', accent: '#d9c27a', eyes: '#3a2f4a', eyeStyle: 'angry', hairStyle: 'hood', prop: 'sword' },
    skills: kit(strike('Sneaky Stab', 'melee'), rage, strike('Shadow Ambush', 'melee')),
  },
  {
    id: 'foe_shade_imp',
    name: 'Shade Imp',
    race: 'dark',
    placeholder: true,
    model: { kind: 'placeholder', body: 'chibi', skin: '#cdb8e8', hair: '#6a4a9a', outfit: '#8a6ab8', accent: '#ff9ad0', eyes: '#ff5aa8', eyeStyle: 'sharp', hairStyle: 'spiky', prop: 'staff' },
    skills: kit(strike('Hex Bolt', 'magic'), quick, burst('Night Bloom')),
  },
  {
    id: 'foe_glim_sprite',
    name: 'Glim Sprite',
    race: 'light',
    placeholder: true,
    model: { kind: 'placeholder', body: 'floater', skin: '#fff6cf', hair: '#ffe68a', outfit: '#fff6cf', accent: '#ffffff', eyes: '#b5891a', eyeStyle: 'dot', prop: 'none' },
    skills: kit(strike('Glint', 'magic'), regen, burst('Radiant Pulse')),
  },
  {
    id: 'foe_rift_eye',
    name: 'Rift Eye',
    race: 'dimension',
    placeholder: true,
    model: { kind: 'placeholder', body: 'floater', skin: '#c8f4f6', hair: '#8fdde3', outfit: '#c8f4f6', accent: '#d7b8ff', eyes: '#2b6c8a', eyeStyle: 'sleepy', prop: 'none' },
    skills: kit(strike('Fold Beam', 'magic'), toughSkin, burst('Space Tear')),
  },
  {
    id: 'foe_moon_witch',
    name: 'Moonveil Witch',
    race: 'dark',
    placeholder: true,
    model: { kind: 'placeholder', body: 'chibi', skin: '#f0e2ff', hair: '#5d3f8f', outfit: '#6e4fa8', accent: '#ffd36e', eyes: '#ff6fb5', eyeStyle: 'sharp', hairStyle: 'long', prop: 'staff' },
    skills: kit(strike('Moon Hex', 'magic'), rage, burst('Eclipse Waltz')),
  },
];
