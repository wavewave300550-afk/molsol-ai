import type { CharacterDef, EnemyDef, TeamSlot, UnitBalance } from '../core/types';
import { USE_TEST_DATA } from '../config/game';
import { CHARACTERS } from './characters';
import { PLACEHOLDER_CHARACTERS, TEST_TEAM } from './test/placeholderCharacters';
import { PLACEHOLDER_ENEMIES } from './test/placeholderEnemies';
import { TEST_UNIT_BALANCE } from './balance/testBalance';
import { CHARACTER_BALANCE } from './balance/characterBalance';

/**
 * Single entry point for unit data. The rest of the game asks this module for
 * characters, enemies and their numbers, so swapping test data for real data
 * only touches this file and `src/data/`.
 */

const characters: CharacterDef[] = [...CHARACTERS, ...(USE_TEST_DATA ? PLACEHOLDER_CHARACTERS : [])];
const enemies: EnemyDef[] = USE_TEST_DATA ? PLACEHOLDER_ENEMIES : [];
const balance: Record<string, UnitBalance> = { ...(USE_TEST_DATA ? TEST_UNIT_BALANCE : {}), ...CHARACTER_BALANCE };

const characterById = new Map(characters.map((c) => [c.id, c]));
const enemyById = new Map(enemies.map((e) => [e.id, e]));

export function allCharacters(): readonly CharacterDef[] {
  return characters;
}

export function getCharacter(id: string): CharacterDef {
  const c = characterById.get(id);
  if (!c) throw new Error(`Unknown character: ${id}`);
  return c;
}

export function getEnemy(id: string): EnemyDef {
  const e = enemyById.get(id);
  if (!e) throw new Error(`Unknown enemy: ${id}`);
  return e;
}

export function getBalance(id: string): UnitBalance {
  const b = balance[id];
  if (!b) throw new Error(`No balance numbers for: ${id}`);
  return b;
}

/** The 5-character team used in battle (front 2 / back 3). */
export function currentTeam(): readonly TeamSlot[] {
  return TEST_TEAM;
}
