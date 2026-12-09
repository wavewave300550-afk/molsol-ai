// Entry points the renderer uses to create unit models.
import type { AdvClass, AdvVariant, SpeciesId, SummonId } from '../../game/types';
import type { UnitModel } from './types';
import { buildMonster, TIER_SCALE } from './monsters';
import { buildAdventurer } from './adventurers';

/**
 * Monster model. tier: 0 base, 1 evolved (+10% size, extra armour/horns), 2 ascended (+20%, crown/halo + aura).
 * boss: a further x1.3. Fliers (lich, imp, gargoyle, wyvern) hover inside the model, so root.position.y stays 0.
 */
export function createMonsterModel(species: SpeciesId | SummonId, opts: { tier?: number; boss?: boolean } = {}): UnitModel {
  const tier = Math.max(0, Math.min(2, opts.tier ?? 0));
  const m = buildMonster(species, tier);
  const s = TIER_SCALE[tier] * (opts.boss ? 1.3 : 1);
  if (s !== 1) m.setScale(s);
  return m;
}

/** Adventurer model. variant 'elite' is x1.12 with gold trim and a cape; 'hero' is x1.2 with a unique look per heroIndex (HEROES). */
export function createAdventurerModel(cls: AdvClass, variant: AdvVariant = 'normal', heroIndex = 0): UnitModel {
  return buildAdventurer(cls, variant, heroIndex);
}
