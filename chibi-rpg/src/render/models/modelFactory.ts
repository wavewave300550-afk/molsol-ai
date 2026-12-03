import type { ModelSpec, PlaceholderModelSpec, RaceId } from '../../core/types';
import { buildPlaceholderModel, type UnitModel } from './PlaceholderModel';
import { buildDaVinciModel } from './characters/DaVinciModel';
import { buildDracoModel } from './characters/DracoModel';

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
 * Creates the 3D model for a unit: a dedicated character model
 * (`kind: 'character'`), or a placeholder chibi. glTF loading is not part of
 * this phase (falls back to a placeholder).
 */
export function createUnitModel(spec: ModelSpec, race: RaceId, opts: { outlines: boolean; boss?: boolean }): UnitModel {
  if (spec.kind === 'character') {
    const scale = (spec.scale ?? 1) * (opts.boss ? 1.35 : 1);
    if (spec.id === 'davinci') return buildDaVinciModel({ outlines: opts.outlines, scale });
    return buildDracoModel({ outlines: opts.outlines, scale });
  }
  const base = spec.kind === 'placeholder' ? spec : FALLBACK;
  const scaled = opts.boss ? { ...base, scale: (base.scale ?? 1) * 1.35 } : base;
  return buildPlaceholderModel(scaled, race, opts);
}
