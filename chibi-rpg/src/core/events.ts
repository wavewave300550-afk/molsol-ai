/** Minimal typed event emitter. */
export class Emitter<T extends Record<string, unknown>> {
  private handlers = new Map<keyof T, Set<(payload: never) => void>>();

  on<K extends keyof T>(type: K, fn: (payload: T[K]) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as (payload: never) => void);
    return () => set!.delete(fn as (payload: never) => void);
  }

  emit<K extends keyof T>(type: K, payload: T[K]): void {
    const set = this.handlers.get(type);
    if (set) for (const fn of [...set]) (fn as (p: T[K]) => void)(payload);
  }
}
