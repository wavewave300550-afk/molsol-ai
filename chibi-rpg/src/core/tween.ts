/** Tiny time-based tween system driven by the render loop. */

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  out: (t: number) => 1 - (1 - t) ** 3,
  in: (t: number) => t * t * t,
  back: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  /** 0 -> 1 -> 0 */
  arc: (t: number) => Math.sin(Math.PI * t),
} satisfies Record<string, Ease>;

interface Tween {
  elapsed: number;
  duration: number;
  update: (k: number) => void;
  easing: Ease;
  resolve: () => void;
}

export class Tweens {
  private list: Tween[] = [];
  /** Global speed factor. */
  timeScale = 1;

  /** Animates k from 0 to 1 over `seconds`. */
  run(seconds: number, update: (k: number) => void, easing: Ease = ease.inOut): Promise<void> {
    return new Promise((resolve) => {
      if (seconds <= 0) {
        update(1);
        resolve();
        return;
      }
      this.list.push({ elapsed: 0, duration: seconds, update, easing, resolve });
    });
  }

  wait(seconds: number): Promise<void> {
    return this.run(seconds, () => {}, ease.linear);
  }

  tick(dt: number): void {
    if (this.list.length === 0) return;
    const step = dt * this.timeScale;
    const done: Tween[] = [];
    for (const t of this.list) {
      t.elapsed += step;
      const k = Math.min(1, t.elapsed / t.duration);
      t.update(t.easing(k));
      if (k >= 1) done.push(t);
    }
    if (done.length) {
      this.list = this.list.filter((t) => !done.includes(t));
      for (const t of done) t.resolve();
    }
  }

  clear(): void {
    const pending = this.list;
    this.list = [];
    for (const t of pending) t.resolve();
  }
}

export function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}
