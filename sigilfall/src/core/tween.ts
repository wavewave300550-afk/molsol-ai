/**
 * Time-scaled tween/timer system. Everything in battle runs through a Clock so the
 * x1/x2 battle speed simply scales `timeScale`.
 */
export type Ease = (t: number) => number;

export const Ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t: number) => t * t * t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t: number) => {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  outExpo: (t: number) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inExpo: (t: number) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)),
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outQuint: (t: number) => 1 - Math.pow(1 - t, 5),
};

interface Task {
  elapsed: number;
  duration: number;
  update?: (t: number, raw: number) => void;
  ease: Ease;
  resolve: () => void;
  done: boolean;
  scaled: boolean;
}

export class Clock {
  timeScale = 1;
  private tasks: Task[] = [];
  private frameFns = new Set<(dt: number, rawDt: number) => void>();

  /** Animate over `duration` seconds (scaled time unless scaled=false). */
  tween(duration: number, update: (t: number, raw: number) => void, ease: Ease = Ease.linear, scaled = true): Promise<void> {
    return new Promise((resolve) => {
      if (duration <= 0) {
        update(1, 1);
        resolve();
        return;
      }
      this.tasks.push({ elapsed: 0, duration, update, ease, resolve, done: false, scaled });
    });
  }

  wait(seconds: number, scaled = true): Promise<void> {
    return new Promise((resolve) => {
      if (seconds <= 0) return resolve();
      this.tasks.push({ elapsed: 0, duration: seconds, ease: Ease.linear, resolve, done: false, scaled });
    });
  }

  /** Per-frame callback receiving scaled dt; returns an unsubscribe fn. */
  onFrame(fn: (dt: number, rawDt: number) => void): () => void {
    this.frameFns.add(fn);
    return () => this.frameFns.delete(fn);
  }

  update(rawDt: number): void {
    const dt = rawDt * this.timeScale;
    // iterate over a snapshot so tasks added during callbacks start next frame
    const list = this.tasks;
    this.tasks = [];
    for (const task of list) {
      if (task.done) continue;
      task.elapsed += task.scaled ? dt : rawDt;
      const raw = Math.min(1, task.elapsed / task.duration);
      task.update?.(task.ease(raw), raw);
      if (raw >= 1) {
        task.done = true;
        task.resolve();
      } else this.tasks.push(task);
    }
    this.frameFns.forEach((fn) => fn(dt, rawDt));
  }

  clear(): void {
    for (const t of this.tasks) t.resolve();
    this.tasks = [];
  }
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const smooth = (t: number) => t * t * (3 - 2 * t);
