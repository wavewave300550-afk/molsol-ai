import type { ModelSpec, PlaceholderModelSpec, RaceId } from '../../core/types';
import { buildPlaceholderModel, type UnitModel } from './PlaceholderModel';

export type { UnitModel } from './PlaceholderModel';

const FALLBACK: PlaceholderModelSpec = {
  kind: 'placeholder',
  body: 'chibi',
  skin: '#ffe3d3',
  hair: '#d9c6ff',
  outfit: '#bfe3ff',
  accent: '#ffe7a3',
  eyes: '#7d5cf0',
  eyeStyle: 'gentle',
};

/**
 * Creates the 3D model for a unit. Real models (`kind: 'gltf'`) are not part
 * of this phase; until they exist a placeholder chibi is used.
 */
export function createUnitModel(spec: ModelSpec, race: RaceId, opts: { outlines: boolean; boss?: boolean }): UnitModel {
  const base = spec.kind === 'placeholder' ? spec : FALLBACK;
  const scaled = opts.boss ? { ...base, scale: (base.scale ?? 1) * 1.35 } : base;
  return buildPlaceholderModel(scaled, race, opts);
}
