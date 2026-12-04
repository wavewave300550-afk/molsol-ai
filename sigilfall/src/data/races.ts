/**
 * The seven races of Elderwyn and the race-advantage wheel.
 *
 *  Human > Dragon > Beast > Ghost > Human      (primary cycle)
 *  Light, Dark > all four primary races
 *  Dimension > Light, Dark
 *  all four primary races > Dimension
 *
 * Advantage multiplies damage by x1.25. Every other matchup is x1.00 —
 * damage is never reduced by a disadvantage.
 */
export type Race = 'human' | 'dragon' | 'beast' | 'ghost' | 'light' | 'dark' | 'dimension';

export const RACES: readonly Race[] = ['human', 'dragon', 'beast', 'ghost', 'light', 'dark', 'dimension'];
export const PRIMARY_RACES: readonly Race[] = ['human', 'dragon', 'beast', 'ghost'];

export const ADVANTAGE_MULT = 1.25;

export interface RaceInfo {
  id: Race;
  name: string;
  color: string; // UI accent
  glow: string; // secondary/glow accent
  sigil: string; // lore name of the race's sigil
  blurb: string;
}

export const RACE_INFO: Record<Race, RaceInfo> = {
  human: { id: 'human', name: 'Human', color: '#f0b54a', glow: '#ffe2a0', sigil: 'Sigil of Resolve', blurb: 'Knights and wanderers whose will can fell even dragons.' },
  dragon: { id: 'dragon', name: 'Dragon', color: '#ef5a3c', glow: '#ffb37a', sigil: 'Sigil of Flame', blurb: 'Scaled kin of the great wyrms; their fire scatters beasts.' },
  beast: { id: 'beast', name: 'Beast', color: '#72c84d', glow: '#c8f59a', sigil: 'Sigil of the Wild', blurb: 'Fang and claw of the deep woods; living blood that rends spirits.' },
  ghost: { id: 'ghost', name: 'Ghost', color: '#59d6e0', glow: '#b9f7ff', sigil: 'Sigil of Echoes', blurb: 'Lingering souls whose chill seeps into mortal hearts.' },
  light: { id: 'light', name: 'Light', color: '#ffe27a', glow: '#fffbe0', sigil: 'Sigil of Dawn', blurb: 'Radiant seraphs; their brilliance overwhelms the four mortal races.' },
  dark: { id: 'dark', name: 'Dark', color: '#a46cf5', glow: '#dcc4ff', sigil: 'Sigil of Dusk', blurb: 'Abyssal lords; their shadow swallows the four mortal races.' },
  dimension: { id: 'dimension', name: 'Dimension', color: '#ff58d2', glow: '#7ff3ff', sigil: 'Sigil of the Rift', blurb: 'Wanderers between worlds who unravel both Light and Dark, yet falter before mortal resolve.' },
};

const CYCLE: Record<string, Race> = { human: 'dragon', dragon: 'beast', beast: 'ghost', ghost: 'human' };

/** Does `attacker` have the advantage over `defender`? */
export function hasAdvantage(attacker: Race, defender: Race): boolean {
  if (CYCLE[attacker] === defender) return true;
  if ((attacker === 'light' || attacker === 'dark') && PRIMARY_RACES.includes(defender)) return true;
  if (attacker === 'dimension' && (defender === 'light' || defender === 'dark')) return true;
  if (PRIMARY_RACES.includes(attacker) && defender === 'dimension') return true;
  return false;
}

export function raceMultiplier(attacker: Race, defender: Race): number {
  return hasAdvantage(attacker, defender) ? ADVANTAGE_MULT : 1;
}

/** Races that `race` is strong against. */
export function strongAgainst(race: Race): Race[] {
  return RACES.filter((r) => hasAdvantage(race, r));
}

/** Races that are strong against `race`. */
export function weakAgainst(race: Race): Race[] {
  return RACES.filter((r) => hasAdvantage(r, race));
}
