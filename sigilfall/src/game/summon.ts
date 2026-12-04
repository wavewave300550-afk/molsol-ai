/**
 * Summon table. Every hero is SSR; a pull either yields a hero or a resource bundle.
 */
import { SUMMON_PITY } from '../data/balance';
import { HEROES } from '../data/heroes';
import type { ItemId } from '../data/items';
import type { Rng } from '../core/rng';

export type SummonResult =
  | { kind: 'hero'; heroId: string; isNew: boolean; shards: number }
  | { kind: 'item'; itemId: ItemId; amount: number };

export interface SummonEntry {
  weight: number;
  result: { kind: 'hero' } | { kind: 'item'; itemId: ItemId; amount: number };
  label: string;
}

/** Published rates (weights sum to 100). */
export const SUMMON_TABLE: SummonEntry[] = [
  { weight: 8, result: { kind: 'hero' }, label: 'SSR Hero' },
  { weight: 7, result: { kind: 'item', itemId: 'prism', amount: 5 }, label: 'Prism Shard x5' },
  { weight: 10, result: { kind: 'item', itemId: 'tome_l', amount: 1 }, label: 'Grand Tome of Insight' },
  { weight: 25, result: { kind: 'item', itemId: 'tome_s', amount: 2 }, label: 'Tome of Insight x2' },
  { weight: 30, result: { kind: 'item', itemId: 'gold', amount: 3000 }, label: 'Gold x3000' },
  { weight: 20, result: { kind: 'item', itemId: 'starstone', amount: 30 }, label: 'Starstone x30' },
];

export interface SummonState {
  pity: number; // pulls since the last hero
  pulls: number; // lifetime pulls
  owned: Set<string>;
}

/**
 * Roll `count` summons. Guarantees: at least one hero per ten-pull, a hero by
 * SUMMON_PITY pulls without one, and the very first ten-pull's hero is one you don't own.
 */
export function rollSummons(rng: Rng, count: number, st: SummonState, dupShards: number): SummonResult[] {
  const firstTen = st.pulls === 0 && count >= 10;
  const out: SummonResult[] = [];
  let gotHero = false;
  for (let i = 0; i < count; i++) {
    const forced = st.pity + 1 >= SUMMON_PITY || (count >= 10 && i === count - 1 && !gotHero);
    const entry = forced ? SUMMON_TABLE[0] : rng.weighted(SUMMON_TABLE, (e) => e.weight);
    st.pulls++;
    if (entry.result.kind === 'hero') {
      st.pity = 0;
      gotHero = true;
      let pool = HEROES.map((h) => h.id);
      if (firstTen) {
        const unowned = pool.filter((id) => !st.owned.has(id));
        if (unowned.length) pool = unowned;
      }
      const heroId = rng.pick(pool);
      const isNew = !st.owned.has(heroId);
      st.owned.add(heroId);
      out.push({ kind: 'hero', heroId, isNew, shards: isNew ? 0 : dupShards });
    } else {
      st.pity++;
      out.push({ kind: 'item', itemId: entry.result.itemId, amount: entry.result.amount });
    }
  }
  return out;
}
