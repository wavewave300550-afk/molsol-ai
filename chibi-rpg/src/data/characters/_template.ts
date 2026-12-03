import type { CharacterDef } from '../../core/types';

/**
 * Template for a real character. Copy this file, rename it, fill it in and add
 * the export to `CHARACTERS` in `./index.ts`. This template is not loaded.
 *
 * - `rarity` is always 'SSR'. `position` is the formation row (front / back).
 * - Level is not stored: every character uses the account level.
 * - No numbers here. Put stats and skill numbers in `CHARACTER_BALANCE`
 *   (`src/data/balance/characterBalance.ts`) under the same id.
 * - `model` can stay a placeholder until the real 3D model exists, then use
 *   a dedicated model (`{ kind: 'character', id }`, see `src/render/models/characters/`)
 *   or `{ kind: 'gltf', url: '...' }`.
 */
export const TEMPLATE_CHARACTER: CharacterDef = {
  id: 'char_example',
  name: 'Example',
  title: 'Title',
  race: 'human',
  rarity: 'SSR',
  position: 'front',
  role: 'warrior',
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
      name: 'Normal skill',
      description: 'สร้างความเสียหาย {power}% ของ ATK ใส่ศัตรู 1 ตัว',
      style: 'melee',
      effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
    },
    passive: {
      name: 'Passive skill',
      description: 'เริ่มการต่อสู้: ATK เพิ่มขึ้น {atk}%',
      trigger: 'battle-start',
      effects: [{ kind: 'buff', target: 'self', stat: 'atk', percent: 'atk' }],
    },
    ultimate: {
      name: 'Ultimate skill',
      description: 'สร้างความเสียหาย {power}% ของ ATK ใส่ศัตรูทั้งหมด',
      style: 'magic',
      effects: [{ kind: 'damage', target: 'enemy-all', power: 'power' }],
    },
  },
};
