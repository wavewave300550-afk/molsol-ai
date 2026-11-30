import { AnimInfo } from "../generated/anims.js";

export type Span = (t: number) => void;

/**
 * A timeline played by a boss: an optional client animation plus scripted steps keyed to ticks
 * (or to named animation events exported from the animation sources, so damage frames match visuals).
 */
export class Act {
  readonly name: string;
  readonly anim?: AnimInfo;
  length: number;
  t = 0;
  /** Boss ignores damage while this runs. */
  invulnerable = false;
  /** May be cut short by a phase change. */
  interruptible = false;
  /** Face the target each tick until `trackUntil`. */
  track = true;
  trackUntil = Number.POSITIVE_INFINITY;
  /** Multiplier on damage the boss takes while this act runs (punish windows > 1). */
  damageTaken = 1;
  readonly hits = new Set<string>();
  private readonly steps = new Map<number, (() => void)[]>();
  private readonly spans: { from: number; to: number; fn: Span }[] = [];
  private nextFn?: () => Act | undefined;
  private cleanupFns: (() => void)[] = [];

  constructor(name: string, anim?: AnimInfo, length?: number) {
    this.name = name;
    this.anim = anim;
    this.length = length ?? anim?.ticks ?? 1;
  }

  ev(name: string): number {
    const v = this.anim?.ev[name];
    if (v === undefined) throw new Error(`${this.name}: animation has no event '${name}'`);
    return v;
  }

  private tick(t: number | string): number {
    return typeof t === "string" ? this.ev(t) : t;
  }

  at(t: number | string, fn: () => void): this {
    const k = Math.max(0, Math.round(this.tick(t)));
    const list = this.steps.get(k) ?? [];
    list.push(fn);
    this.steps.set(k, list);
    return this;
  }

  during(from: number | string, to: number | string, fn: Span): this {
    this.spans.push({ from: this.tick(from), to: this.tick(to), fn });
    return this;
  }

  every(from: number | string, to: number | string, step: number, fn: Span): this {
    const f = this.tick(from);
    return this.during(f, to, (t) => {
      if ((t - f) % step === 0) fn(t);
    });
  }

  then(fn: () => Act | undefined): this {
    this.nextFn = fn;
    return this;
  }

  cleanup(fn: () => void): this {
    this.cleanupFns.push(fn);
    return this;
  }

  commit(t: number | string): this {
    this.trackUntil = this.tick(t);
    return this;
  }

  with(opts: Partial<Pick<Act, "invulnerable" | "interruptible" | "track" | "damageTaken">>): this {
    Object.assign(this, opts);
    return this;
  }

  /** Runs this tick's spans and steps. Returns true when the act has finished. */
  step(): boolean {
    const t = this.t;
    for (const s of this.spans) if (t >= s.from && t <= s.to) s.fn(t);
    const fns = this.steps.get(t);
    if (fns) for (const fn of fns) fn();
    this.t++;
    return this.t >= this.length;
  }

  next(): Act | undefined {
    return this.nextFn?.();
  }

  finish(): void {
    for (const fn of this.cleanupFns) {
      try {
        fn();
      } catch {
        // cleanup must never break the boss loop
      }
    }
    this.cleanupFns = [];
  }
}
