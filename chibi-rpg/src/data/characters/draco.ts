import type { CharacterDef } from '../../core/types';

/**
 * Draco — Dragon · Mage · Backline.
 * Numbers: `CHARACTER_BALANCE.draco` in `src/data/balance/characterBalance.ts`.
 */
export const DRACO: CharacterDef = {
  id: 'draco',
  name: 'Draco',
  title: 'Infernal Wyrm Prince',
  race: 'dragon',
  rarity: 'SSR',
  position: 'back',
  role: 'mage',
  model: { kind: 'character', id: 'draco' },
  skills: {
    normal: {
      name: 'Flare Claw',
      description: 'ยิงกรงเล็บเพลิงเวทใส่ศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK',
      style: 'magic',
      effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }],
    },
    passive: {
      name: 'Dragonblood Blaze',
      description: 'หลังโจมตีทุกครั้ง (Normal และ Ultimate): สะสมพลังไฟ 1 ชั้น ความเสียหายที่ทำเพิ่มขึ้น {percent}% ต่อชั้น สูงสุด {stacks} ชั้น (อยู่ตลอดการต่อสู้)',
      trigger: 'after-attack',
      effects: [{ kind: 'buff', target: 'self', stat: 'dmgBonus', percent: 'percent', maxStacks: 'stacks' }],
      also: [{ trigger: 'after-ultimate', effects: [{ kind: 'buff', target: 'self', stat: 'dmgBonus', percent: 'percent', maxStacks: 'stacks' }] }],
    },
    ultimate: {
      name: 'Infernal Dragonburst',
      description: 'กางปีกทะยานขึ้นฟ้า อัญเชิญมังกรเพลิงยักษ์ระเบิดใส่ศัตรูทั้งหมด สร้างความเสียหาย {power}% ของ ATK',
      style: 'magic',
      effects: [{ kind: 'damage', target: 'enemy-all', power: 'power' }],
    },
  },
};
