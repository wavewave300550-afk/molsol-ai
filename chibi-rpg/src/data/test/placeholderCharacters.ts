import type { CharacterDef, TeamSlot } from '../../core/types';

/**
 * TEMPORARY test characters with placeholder 3D models.
 * They exist only so the battle system can be tested; they will be replaced
 * by the real characters once the reference art arrives.
 *
 * No numbers here. Their stats and skill values are in
 * `src/data/balance/testBalance.ts`.
 */
export const PLACEHOLDER_CHARACTERS: CharacterDef[] = [
  {
    id: 'test_aria',
    name: 'Aria',
    title: 'Dawnpetal Knight',
    race: 'human',
    rarity: 'SSR',
    placeholder: true,
    model: {
      kind: 'placeholder',
      body: 'chibi',
      skin: '#ffe3d3',
      hair: '#ffcf7a',
      outfit: '#8fc9ff',
      accent: '#ffe9a8',
      eyes: '#5aa0e6',
      eyeStyle: 'sparkle',
      hairStyle: 'bob',
      prop: 'sword',
    },
    skills: {
      normal: {
        name: 'Petal Slash',
        description: 'ฟันศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
        style: 'melee',
        effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
      },
      passive: {
        name: 'Steadfast Heart',
        description: 'เริ่มการต่อสู้: DEF ของตัวเองเพิ่มขึ้น {def}% ตลอดการต่อสู้',
        trigger: 'battle-start',
        effects: [{ kind: 'buff', target: 'self', stat: 'def', percent: 'def' }],
      },
      ultimate: {
        name: 'Dawnbreak Blade',
        description: 'สร้างความเสียหาย {power}% ของ ATK ใส่ศัตรู 1 ตัว และเพิ่ม ATK ตัวเอง {atk}% เป็นเวลา {turns} เทิร์น',
        style: 'melee',
        effects: [
          { kind: 'damage', target: 'enemy-single', power: 'power' },
          { kind: 'buff', target: 'self', stat: 'atk', percent: 'atk', turns: 'turns' },
        ],
      },
    },
  },
  {
    id: 'test_ember',
    name: 'Ember',
    title: 'Little Flame Wyrm',
    race: 'dragon',
    rarity: 'SSR',
    placeholder: true,
    model: {
      kind: 'placeholder',
      body: 'chibi',
      skin: '#ffe0cf',
      hair: '#ff8a8a',
      outfit: '#ffb98a',
      accent: '#ffe08a',
      eyes: '#e0504a',
      eyeStyle: 'sharp',
      hairStyle: 'spiky',
      prop: 'claw',
    },
    skills: {
      normal: {
        name: 'Ember Claw',
        description: 'ข่วนศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
        style: 'melee',
        effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
      },
      passive: {
        name: 'Kindled Scales',
        description: 'หลังโจมตีปกติ: ATK ของตัวเองเพิ่มขึ้น {atk}% เป็นเวลา {turns} เทิร์น',
        trigger: 'after-attack',
        effects: [{ kind: 'buff', target: 'self', stat: 'atk', percent: 'atk', turns: 'turns' }],
      },
      ultimate: {
        name: 'Sunfire Roar',
        description: 'พ่นไฟใส่ศัตรูทั้งหมด สร้างความเสียหาย {power}% ของ ATK',
        style: 'magic',
        effects: [{ kind: 'damage', target: 'enemy-all', power: 'power' }],
      },
    },
  },
  {
    id: 'test_mochi',
    name: 'Mochi',
    title: 'Cloudpaw Ranger',
    race: 'beast',
    rarity: 'SSR',
    placeholder: true,
    model: {
      kind: 'placeholder',
      body: 'chibi',
      skin: '#fff0e0',
      hair: '#f5d6a8',
      outfit: '#b7ecc9',
      accent: '#ffd0e0',
      eyes: '#4aa06a',
      eyeStyle: 'gentle',
      hairStyle: 'twin',
      prop: 'orb',
    },
    skills: {
      normal: {
        name: 'Pounce Shot',
        description: 'ยิงศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
        style: 'ranged',
        effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
      },
      passive: {
        name: 'Wild Instinct',
        description: 'เริ่มการต่อสู้: SPD ของตัวเองเพิ่มขึ้น {spd}% ตลอดการต่อสู้',
        trigger: 'battle-start',
        effects: [{ kind: 'buff', target: 'self', stat: 'spd', percent: 'spd' }],
      },
      ultimate: {
        name: 'Hundred Paws',
        description: 'รัวโจมตีศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
        style: 'ranged',
        effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
      },
    },
  },
  {
    id: 'test_seraphine',
    name: 'Seraphine',
    title: 'Starbell Cleric',
    race: 'light',
    rarity: 'SSR',
    placeholder: true,
    model: {
      kind: 'placeholder',
      body: 'chibi',
      skin: '#fff1e6',
      hair: '#fff3c4',
      outfit: '#ffffff',
      accent: '#ffd76e',
      eyes: '#e0a81e',
      eyeStyle: 'gentle',
      hairStyle: 'long',
      prop: 'staff',
    },
    skills: {
      normal: {
        name: 'Twinkle Bolt',
        description: 'ยิงแสงใส่ศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
        style: 'ranged',
        effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
      },
      passive: {
        name: 'Gentle Glow',
        description: 'เริ่มเทิร์นของตัวเอง: ฟื้นฟู HP ให้พันธมิตรที่ HP ต่ำที่สุด {heal}% ของ HP สูงสุด',
        trigger: 'turn-start',
        effects: [{ kind: 'heal', target: 'ally-lowest', percentMaxHp: 'heal' }],
      },
      ultimate: {
        name: 'Sanctuary Chime',
        description: 'ฟื้นฟู HP พันธมิตรทั้งหมด {heal}% ของ HP สูงสุด และเพิ่ม DEF {def}% เป็นเวลา {turns} เทิร์น',
        style: 'support',
        effects: [
          { kind: 'heal', target: 'ally-all', percentMaxHp: 'heal' },
          { kind: 'buff', target: 'ally-all', stat: 'def', percent: 'def', turns: 'turns' },
        ],
      },
    },
  },
  {
    id: 'test_prisma',
    name: 'Prisma',
    title: 'Rift Weaver',
    race: 'dimension',
    rarity: 'SSR',
    placeholder: true,
    model: {
      kind: 'placeholder',
      body: 'chibi',
      skin: '#f3ecff',
      hair: '#b9a4ff',
      outfit: '#9fe6ea',
      accent: '#ffb3dc',
      eyes: '#7d5cf0',
      eyeStyle: 'sleepy',
      hairStyle: 'hood',
      prop: 'orb',
    },
    skills: {
      normal: {
        name: 'Prism Shard',
        description: 'ยิงเศษมิติใส่ศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
        style: 'magic',
        effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
      },
      passive: {
        name: 'Folded Moment',
        description: 'หลังโจมตีปกติ: SPD ของตัวเองเพิ่มขึ้น {spd}% เป็นเวลา {turns} เทิร์น',
        trigger: 'after-attack',
        effects: [{ kind: 'buff', target: 'self', stat: 'spd', percent: 'spd', turns: 'turns' }],
      },
      ultimate: {
        name: 'Kaleidoscope Rift',
        description: 'สร้างความเสียหาย {power}% ของ ATK ใส่ศัตรูทั้งหมด และเพิ่ม ATK พันธมิตรทั้งหมด {atk}% เป็นเวลา {turns} เทิร์น',
        style: 'magic',
        effects: [
          { kind: 'damage', target: 'enemy-all', power: 'power' },
          { kind: 'buff', target: 'ally-all', stat: 'atk', percent: 'atk', turns: 'turns' },
        ],
      },
    },
  },
];

/** Test team: front row 2, back row 3. */
export const TEST_TEAM: TeamSlot[] = [
  { characterId: 'test_aria', slot: { row: 'front', index: 0 } },
  { characterId: 'test_ember', slot: { row: 'front', index: 1 } },
  { characterId: 'test_mochi', slot: { row: 'back', index: 0 } },
  { characterId: 'test_seraphine', slot: { row: 'back', index: 1 } },
  { characterId: 'test_prisma', slot: { row: 'back', index: 2 } },
];
