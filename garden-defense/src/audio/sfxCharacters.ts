import type { SfxRecipe } from "./synth.ts";

/**
 * Character and gameplay sounds added in Phase 7: zombie voices and
 * footsteps, the new plants, the shovel and extra interface sounds.
 */
export const CHARACTER_SFX = {} satisfies Record<string, SfxRecipe>;

/** Minimum seconds between two plays of the same sound (see `SFX_GAP`). */
export const CHARACTER_SFX_GAP: Partial<Record<keyof typeof CHARACTER_SFX, number>> = {};
