import type { CharacterDef, EnemyDef, Row, TeamSlot, UnitBalance } from '../core/types';
import { USE_TEST_DATA } from '../config/game';
import { CHARACTERS } from './characters';
import { PLACEHOLDER_CHARACTERS } from './test/placeholderCharacters';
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

/** Team shape: 2 in the front row, 3 in the back row. */
export const TEAM_ROWS: Readonly<Record<Row, number>> = { front: 2, back: 3 };

/** A saved team: character id per slot (null = empty slot). */
export interface TeamIds {
  front: Array<string | null>;
  back: Array<string | null>;
}

/** Characters that may stand in a row (each character has a fixed position). */
export function candidatesFor(row: Row): readonly CharacterDef[] {
  return characters.filter((c) => c.position === row);
}

/** Default team: the first characters of each row, real characters first. */
export function defaultTeam(): TeamIds {
  const pick = (row: Row) => {
    const ids: Array<string | null> = candidatesFor(row)
      .slice(0, TEAM_ROWS[row])
      .map((c) => c.id);
    while (ids.length < TEAM_ROWS[row]) ids.push(null);
    return ids;
  };
  return { front: pick('front'), back: pick('back') };
}

/** Drops unknown ids, wrong rows and duplicates from a saved team; keeps the slot layout. */
export function sanitizeTeam(t: Partial<TeamIds> | null | undefined): TeamIds {
  if (!t || !Array.isArray(t.front) || !Array.isArray(t.back)) return defaultTeam();
  const seen = new Set<string>();
  const clean = (row: Row, ids: Array<string | null>) =>
    Array.from({ length: TEAM_ROWS[row] }, (_, i) => {
      const id = ids[i];
      const c = typeof id === 'string' ? characterById.get(id) : undefined;
      if (!c || c.position !== row || seen.has(c.id)) return null;
      seen.add(c.id);
      return c.id;
    });
  const out = { front: clean('front', t.front), back: clean('back', t.back) };
  return teamSize(out) > 0 ? out : defaultTeam();
}

export function teamSize(t: TeamIds): number {
  return [...t.front, ...t.back].filter(Boolean).length;
}

/** How many slots can be filled with the current roster (5 when there are enough characters). */
export function fullTeamSize(): number {
  return (['front', 'back'] as const).reduce((n, row) => n + Math.min(TEAM_ROWS[row], candidatesFor(row).length), 0);
}

/** Converts a saved team into battle slots. */
export function teamSlots(t: TeamIds): TeamSlot[] {
  const out: TeamSlot[] = [];
  for (const row of ['front', 'back'] as const) {
    t[row].forEach((id, index) => {
      if (id) out.push({ characterId: id, slot: { row, index } });
    });
  }
  return out;
}
