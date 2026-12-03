import type { RaceId } from '../core/types';

/**
 * Race rules (final game rules, not test values).
 *
 *  Human  > Dragon > Beast > Ghost > Human     (the four main races, a cycle)
 *  Light, Dark > all four main races
 *  Dimension   > Light, Dark
 *  all four main races > Dimension
 *
 * Advantage multiplies damage by 1.25. Every other pairing is 1.00:
 * there is never a damage penalty.
 */

export const RACE_IDS: readonly RaceId[] = ['human', 'dragon', 'beast', 'ghost', 'light', 'dark', 'dimension'];

export const MAIN_RACES: readonly RaceId[] = ['human', 'dragon', 'beast', 'ghost'];

export const RACE_ADVANTAGE_MULTIPLIER = 1.25;
export const RACE_NEUTRAL_MULTIPLIER = 1.0;

/** attacker -> races it beats */
export const RACE_ADVANTAGE: Readonly<Record<RaceId, readonly RaceId[]>> = {
  human: ['dragon', 'dimension'],
  dragon: ['beast', 'dimension'],
  beast: ['ghost', 'dimension'],
  ghost: ['human', 'dimension'],
  light: MAIN_RACES,
  dark: MAIN_RACES,
  dimension: ['light', 'dark'],
};

export function hasRaceAdvantage(attacker: RaceId, defender: RaceId): boolean {
  return RACE_ADVANTAGE[attacker].includes(defender);
}

export function raceMultiplier(attacker: RaceId, defender: RaceId): number {
  return hasRaceAdvantage(attacker, defender) ? RACE_ADVANTAGE_MULTIPLIER : RACE_NEUTRAL_MULTIPLIER;
}

/** Races that beat `race`. */
export function racesStrongAgainst(race: RaceId): RaceId[] {
  return RACE_IDS.filter((r) => hasRaceAdvantage(r, race));
}

export interface RaceInfo {
  id: RaceId;
  name: string;
  nameTh: string;
  /** Main UI colour (pastel) and a deeper tone for text / outlines. */
  color: string;
  deep: string;
}

export const RACES: Readonly<Record<RaceId, RaceInfo>> = {
  human: { id: 'human', name: 'Human', nameTh: 'มนุษย์', color: '#ffd9a8', deep: '#c9813a' },
  dragon: { id: 'dragon', name: 'Dragon', nameTh: 'มังกร', color: '#ffb3b3', deep: '#d0565f' },
  beast: { id: 'beast', name: 'Beast', nameTh: 'สัตว์อสูร', color: '#bdecc0', deep: '#4f9d63' },
  ghost: { id: 'ghost', name: 'Ghost', nameTh: 'วิญญาณ', color: '#cfd4ff', deep: '#6a6fc4' },
  light: { id: 'light', name: 'Light', nameTh: 'แสง', color: '#fff0a6', deep: '#c99a1c' },
  dark: { id: 'dark', name: 'Dark', nameTh: 'มืด', color: '#d8b8f5', deep: '#7a43b5' },
  dimension: { id: 'dimension', name: 'Dimension', nameTh: 'มิติ', color: '#a9eef0', deep: '#2f9aa8' },
};
