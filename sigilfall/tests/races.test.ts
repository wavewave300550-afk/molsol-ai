import { describe, expect, it } from 'vitest';
import { RACES, hasAdvantage, raceMultiplier } from '../src/data/races';

describe('race advantage wheel', () => {
  it('primary cycle', () => {
    expect(hasAdvantage('human', 'dragon')).toBe(true);
    expect(hasAdvantage('dragon', 'beast')).toBe(true);
    expect(hasAdvantage('beast', 'ghost')).toBe(true);
    expect(hasAdvantage('ghost', 'human')).toBe(true);
    expect(hasAdvantage('dragon', 'human')).toBe(false);
  });
  it('light and dark beat the four primaries', () => {
    for (const a of ['light', 'dark'] as const)
      for (const d of ['human', 'dragon', 'beast', 'ghost'] as const) expect(hasAdvantage(a, d)).toBe(true);
    expect(hasAdvantage('light', 'dark')).toBe(false);
    expect(hasAdvantage('dark', 'light')).toBe(false);
  });
  it('dimension beats light and dark; primaries beat dimension', () => {
    expect(hasAdvantage('dimension', 'light')).toBe(true);
    expect(hasAdvantage('dimension', 'dark')).toBe(true);
    for (const p of ['human', 'dragon', 'beast', 'ghost'] as const) {
      expect(hasAdvantage(p, 'dimension')).toBe(true);
      expect(hasAdvantage('dimension', p)).toBe(false);
    }
  });
  it('multiplier is only ever 1.25 or 1.00 (never reduced)', () => {
    for (const a of RACES) for (const d of RACES) expect([1, 1.25]).toContain(raceMultiplier(a, d));
  });
});
