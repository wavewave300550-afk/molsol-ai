import type { EnemySpecies } from "./types.ts";

/** The catalogue of enemy types. New zombies register here. */
export class EnemyRegistry {
  private readonly species = new Map<string, EnemySpecies>();

  register(species: EnemySpecies): this {
    if (this.species.has(species.id)) throw new Error(`Enemy species "${species.id}" is already registered`);
    this.species.set(species.id, species);
    return this;
  }

  get(id: string): EnemySpecies | undefined {
    return this.species.get(id);
  }

  require(id: string): EnemySpecies {
    const s = this.species.get(id);
    if (!s) throw new Error(`Unknown enemy species "${id}"`);
    return s;
  }

  list(): EnemySpecies[] {
    return [...this.species.values()];
  }
}
