import type { PlantSpecies } from "./types.ts";

/**
 * The catalogue of plant species. New species register here and immediately
 * get a seed card, planting, picking and portraits for free.
 */
export class PlantRegistry {
  private readonly species = new Map<string, PlantSpecies>();

  register(species: PlantSpecies): this {
    if (this.species.has(species.id)) throw new Error(`Plant species "${species.id}" is already registered`);
    this.species.set(species.id, species);
    return this;
  }

  get(id: string): PlantSpecies | undefined {
    return this.species.get(id);
  }

  require(id: string): PlantSpecies {
    const s = this.species.get(id);
    if (!s) throw new Error(`Unknown plant species "${id}"`);
    return s;
  }

  /** Species in registration order (the seed tray order). */
  list(): PlantSpecies[] {
    return [...this.species.values()];
  }
}
