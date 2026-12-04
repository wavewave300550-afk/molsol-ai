type Handler<T> = (payload: T) => void;

/** Minimal typed event emitter used for game-state change notifications. */
export class Emitter<Events extends Record<string, unknown>> {
  private handlers: { [K in keyof Events]?: Set<Handler<Events[K]>> } = {};
  on<K extends keyof Events>(name: K, fn: Handler<Events[K]>): () => void {
    (this.handlers[name] ??= new Set()).add(fn);
    return () => this.handlers[name]?.delete(fn);
  }
  emit<K extends keyof Events>(name: K, payload: Events[K]): void {
    this.handlers[name]?.forEach((fn) => fn(payload));
  }
}
