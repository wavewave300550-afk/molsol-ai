import type { StageDef, TeamSlot } from '../core/types';
import { defaultTeam, getBalance, getCharacter, getEnemy, teamSlots } from '../data/roster';
import type { UnitInit } from './types';

/**
 * Builds the unit list for a stage. Player characters always use the account
 * level (there is no separate character level).
 */
export function buildBattleUnits(stage: StageDef, accountLevel: number, team: readonly TeamSlot[] = teamSlots(defaultTeam())): UnitInit[] {
  const players: UnitInit[] = team.map((slot, i) => {
    const def = getCharacter(slot.characterId);
    const bal = getBalance(def.id);
    return {
      uid: `p${i}`,
      defId: def.id,
      name: def.name,
      side: 'player',
      race: def.race,
      slot: slot.slot,
      level: accountLevel,
      boss: false,
      model: def.model,
      skills: def.skills,
      numbers: bal.skills,
      baseStats: bal.base,
    };
  });

  const enemies: UnitInit[] = stage.enemies.map((placement, i) => {
    const def = getEnemy(placement.enemyId);
    const bal = getBalance(def.id);
    return {
      uid: `e${i}`,
      defId: def.id,
      name: def.name,
      side: 'enemy',
      race: def.race,
      slot: placement.slot,
      level: stage.enemyLevel,
      boss: placement.boss === true,
      model: def.model,
      skills: def.skills,
      numbers: bal.skills,
      baseStats: bal.base,
    };
  });

  return [...players, ...enemies];
}
