import type { CharacterDef } from '../../core/types';

/**
 * Da Vinci — Human · Tank · Frontline.
 * Numbers: `CHARACTER_BALANCE.davinci` in `src/data/balance/characterBalance.ts`.
 */
export const DA_VINCI: CharacterDef = {
  id: 'davinci',
  name: 'Da Vinci',
  title: 'Clockwork Polymath',
  race: 'human',
  rarity: 'SSR',
  position: 'front',
  role: 'tank',
  model: { kind: 'character', id: 'davinci' },
  skills: {
    normal: {
      name: 'Clockwork Thrust',
      description: 'พุ่งแขนกลใส่ศัตรู 1 ตัว สร้างความเสียหาย {power}% ของ ATK และได้รับโล่ป้องกัน {shield}% ของ HP สูงสุด เป็นเวลา {turns} เทิร์น',
      style: 'melee',
      effects: [
        { kind: 'damage', target: 'enemy-single', power: 'power' },
        { kind: 'shield', target: 'self', percentMaxHp: 'shield', turns: 'turns' },
      ],
    },
    passive: {
      name: 'Ingenious Guard',
      description: 'ลดความเสียหายที่ได้รับ {reduce}% ตลอดการต่อสู้ · เมื่อถูกโจมตี: สะสมพลังงานกลไก +{energy} พลัง Ultimate',
      trigger: 'battle-start',
      effects: [{ kind: 'buff', target: 'self', stat: 'dmgReduction', percent: 'reduce' }],
      also: [{ trigger: 'when-hit', effects: [{ kind: 'energy', target: 'self', amount: 'energy' }] }],
    },
    ultimate: {
      name: 'Aegis of Invention',
      description:
        'สร้างกลไกยักษ์ออกมาโจมตีศัตรูทั้งหมด {power}% ของ ATK ได้รับโล่ทรงพลัง {shield}% ของ HP สูงสุด เป็นเวลา {shieldTurns} เทิร์น และยั่วยุศัตรูทั้งหมดให้โจมตีตัวเอง {tauntTurns} เทิร์น',
      style: 'magic',
      effects: [
        { kind: 'damage', target: 'enemy-all', power: 'power' },
        { kind: 'shield', target: 'self', percentMaxHp: 'shield', turns: 'shieldTurns' },
        { kind: 'taunt', target: 'enemy-all', turns: 'tauntTurns' },
      ],
    },
  },
};
