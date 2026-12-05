/**
 * Tick-based choreography: steps at fixed times plus repeating steps over a window.
 * Every step is isolated so one failure never stalls a sequence.
 */
export class Timeline {
  private steps: { at: number; fn: () => void }[] = [];
  private loops: { from: number; to: number; every: number; fn: (k: number) => void }[] = [];
  t = 0;

  constructor(readonly seconds: number) {}

  get length(): number {
    return Math.round(this.seconds * 20);
  }

  /** Run `fn` once at `sec` seconds. */
  at(sec: number, fn: () => void): this {
    this.steps.push({ at: Math.max(0, Math.round(sec * 20)), fn });
    return this;
  }

  /** Run `fn(k)` every `every` seconds from `from` to `to` (inclusive); k counts calls from 0. */
  every(from: number, to: number, every: number, fn: (k: number) => void): this {
    this.loops.push({
      from: Math.round(from * 20),
      to: Math.round(to * 20),
      every: Math.max(1, Math.round(every * 20)),
      fn,
    });
    return this;
  }

  get time(): number {
    return this.t / 20;
  }

  /** Advance one tick. Returns false once the sequence has finished. */
  update(): boolean {
    const t = this.t;
    for (const s of this.steps) {
      if (s.at === t) run(s.fn);
    }
    for (const l of this.loops) {
      if (t >= l.from && t <= l.to && (t - l.from) % l.every === 0) {
        const k = (t - l.from) / l.every;
        run(() => l.fn(k));
      }
    }
    this.t++;
    return this.t <= this.length;
  }
}

function run(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.warn(`[mythos] timeline step failed: ${e}`);
  }
}
