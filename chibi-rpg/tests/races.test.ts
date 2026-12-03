import { describe, expect, it } from 'vitest';
import type { RaceId } from '../src/core/types';
import { RACE_IDS, raceMultiplier } from '../src/data/races';

/** Expected wins, written straight from the design brief. */
const WINS: Array<[RaceId, RaceId]> = [
  ['human', 'dragon'],
  ['dragon', 'beast'],
  ['beast', 'ghost'],
  ['ghost', 'human'],
  ...(['light', 'dark'] as RaceId[]).flatMap((r) => (['human', 'dragon', 'beast', 'ghost'] as RaceId[]).map((m) => [r, m] as [RaceId, RaceId])),
  ['dimension', 'light'],
  ['dimension', 'dark'],
  ...(['human', 'dragon', 'beast', 'ghost'] as RaceId[]).map((m) => [m, 'dimension'] as [RaceId, RaceId]),
];

describe('race chart', () => {
  it('has seven races', () => {
    expect(RACE_IDS).toHaveLength(7);
  });

  it('gives exactly 1.25 for every advantage in the brief and 1.00 for every other pairing', () => {
    for (const a of RACE_IDS) {
      for (const d of RACE_IDS) {
        const expected = WINS.some(([x, y]) => x === a && y === d) ? 1.25 : 1.0;
        expect(raceMultiplier(a, d), `${a} -> ${d}`).toBe(expected);
      }
    }
  });

  it('never reduces damage', () => {
    for (const a of RACE_IDS) for (const d of RACE_IDS) expect(raceMultiplier(a, d)).toBeGreaterThanOrEqual(1);
  });

  it('has no mutual advantage', () => {
    for (const a of RACE_IDS) for (const d of RACE_IDS) {
      if (raceMultiplier(a, d) > 1) expect(raceMultiplier(d, a)).toBe(1);
    }
  });
});
