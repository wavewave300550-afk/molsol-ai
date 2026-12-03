import { Registry } from '../core/Registry';
import type { BossDef, DimensionDef, ElementDef, EnemyDef, GrimoireDef, SpellDef } from './types';

/** Global content registries. Populated by `registerContent()` in content/index.ts. */
export const Elements = new Registry<ElementDef>('element');
export const Spells = new Registry<SpellDef>('spell');
export const Grimoires = new Registry<GrimoireDef>('grimoire');
export const Enemies = new Registry<EnemyDef>('enemy');
export const Bosses = new Registry<BossDef>('boss');
export const Dimensions = new Registry<DimensionDef>('dimension');
