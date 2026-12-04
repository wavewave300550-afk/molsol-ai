import type { Kit } from '../kit';
import type { ThemeOut } from '../theme';
import { verdant } from './verdant';

export function twilight(k: Kit): ThemeOut {
  return verdant(k);
}
