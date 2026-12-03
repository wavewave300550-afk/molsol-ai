import type { CharacterDef } from '../../core/types';
import { DA_VINCI } from './davinci';
import { DRACO } from './draco';

/**
 * REAL characters (one file per character). See `_template.ts` for the shape
 * of an entry; numbers go in `src/data/balance/characterBalance.ts`.
 */
export const CHARACTERS: CharacterDef[] = [DA_VINCI, DRACO];
