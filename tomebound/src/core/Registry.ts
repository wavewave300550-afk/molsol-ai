/**
 * A content registry. Every extensible thing in the game (grimoires, spells,
 * enemies, bosses, dimensions, elements) is a plain definition object
 * registered here, so new content is added by writing a definition file and
 * registering it in `src/content/index.ts` — no engine changes required.
 */
export class Registry<T extends { id: string }> {
  private items = new Map<string, T>();

  constructor(readonly kind: string) {}

  register(def: T): T {
    if (this.items.has(def.id)) {
      throw new Error(`[${this.kind}] duplicate id "${def.id}"`);
    }
    this.items.set(def.id, def);
    return def;
  }

  get(id: string): T {
    const def = this.items.get(id);
    if (!def) throw new Error(`[${this.kind}] unknown id "${id}"`);
    return def;
  }

  tryGet(id: string): T | undefined {
    return this.items.get(id);
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  all(): T[] {
    return [...this.items.values()];
  }
}
