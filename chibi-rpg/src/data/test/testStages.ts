import type { ChapterDef, EnemyPlacement, FormationSlot, StageDef } from '../../core/types';

/**
 * TEST stages for the Adventure story and the Tower. Enemy line-ups and
 * enemy levels are test values; story content comes later.
 */

const F0: FormationSlot = { row: 'front', index: 0 };
const F1: FormationSlot = { row: 'front', index: 1 };
const B0: FormationSlot = { row: 'back', index: 0 };
const B1: FormationSlot = { row: 'back', index: 1 };
const B2: FormationSlot = { row: 'back', index: 2 };

function place(enemyId: string, slot: FormationSlot, boss = false): EnemyPlacement {
  return boss ? { enemyId, slot, boss } : { enemyId, slot };
}

function adventure(n: number, name: string, enemyLevel: number, enemies: EnemyPlacement[]): StageDef {
  return { id: `adv-1-${n}`, mode: 'adventure', name, label: `1-${n}`, enemyLevel, enemies, arena: 'meadow' };
}

export const ADVENTURE_CHAPTERS: ChapterDef[] = [
  {
    id: 'chapter-1',
    name: 'Chapter 1',
    subtitle: 'Whisperbloom Meadow',
    stages: [
      adventure(1, 'Sprouting Path', 1, [place('foe_moss_slime', F0), place('foe_moss_slime', F1), place('foe_thorn_pup', B1)]),
      adventure(2, 'Lantern Grove', 1, [place('foe_wisp', F0), place('foe_wisp', F1), place('foe_wisp', B0), place('foe_thorn_pup', B2)]),
      adventure(3, 'Ember Hollow', 2, [place('foe_drakeling', F0), place('foe_bandit', F1), place('foe_drakeling', B1)]),
      adventure(4, 'Dusk & Dawn Bridge', 2, [
        place('foe_shade_imp', F0),
        place('foe_glim_sprite', F1),
        place('foe_shade_imp', B0),
        place('foe_glim_sprite', B2),
      ]),
      adventure(5, 'Folded Sky', 3, [place('foe_rift_eye', F0), place('foe_rift_eye', F1), place('foe_rift_eye', B1)]),
      adventure(6, 'Moonveil Gate', 3, [
        place('foe_bandit', F0),
        place('foe_shade_imp', F1),
        place('foe_wisp', B0),
        place('foe_moon_witch', B1, true),
        place('foe_rift_eye', B2),
      ]),
    ],
  },
];

export const TOWER_FLOOR_COUNT = 30;

/** Enemy pools the tower cycles through, so every race shows up. */
const TOWER_SETS: string[][] = [
  ['foe_moss_slime', 'foe_thorn_pup', 'foe_moss_slime'],
  ['foe_wisp', 'foe_wisp', 'foe_shade_imp'],
  ['foe_drakeling', 'foe_bandit', 'foe_drakeling'],
  ['foe_glim_sprite', 'foe_shade_imp', 'foe_glim_sprite'],
  ['foe_rift_eye', 'foe_bandit', 'foe_rift_eye'],
];

const TOWER_SLOTS: FormationSlot[] = [F0, F1, B1, B0, B2];

export function towerFloor(floor: number): StageDef {
  const set = TOWER_SETS[(floor - 1) % TOWER_SETS.length];
  const count = Math.min(5, 3 + Math.floor((floor - 1) / 10));
  const enemies: EnemyPlacement[] = [];
  for (let i = 0; i < count; i++) {
    enemies.push(place(set[i % set.length], TOWER_SLOTS[i]));
  }
  if (floor % 10 === 0) {
    enemies[enemies.length - 1] = place('foe_moon_witch', TOWER_SLOTS[enemies.length - 1], true);
  }
  return {
    id: `tower-${floor}`,
    mode: 'tower',
    name: `Floor ${floor}`,
    label: `${floor}F`,
    enemyLevel: floor,
    enemies,
    arena: 'tower',
  };
}

export function findStage(stageId: string): StageDef | undefined {
  if (stageId.startsWith('tower-')) {
    const floor = Number(stageId.slice(6));
    return floor >= 1 && floor <= TOWER_FLOOR_COUNT ? towerFloor(floor) : undefined;
  }
  for (const chapter of ADVENTURE_CHAPTERS) {
    const stage = chapter.stages.find((s) => s.id === stageId);
    if (stage) return stage;
  }
  return undefined;
}
