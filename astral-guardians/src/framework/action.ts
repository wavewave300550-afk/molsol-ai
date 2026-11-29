import { system } from "@minecraft/server";

export type EndReason = "done" | "cancel";

/**
 * A scripted sequence that plays out over a fixed number of ticks: the unit abilities are made of.
 *
 *     const a = session.begin("jab", 8);    // starts now and replaces whatever was playing
 *     a.at(2, () => hit());                 // 2 ticks after the start
 *     a.every(0, 58, 2, (i) => punch(i));   // repeated beats
 *     a.onEnd((reason) => cleanUp());       // always runs exactly once: "done" or "cancel"
 *
 * Offsets are measured from the server tick on which the action was created, so `at(n)` lines up
 * with a client animation that was started (by a pose change) on that same tick. The owning session
 * steps the action once per tick and guarantees the end handlers run even when it is cut short
 * (owner died, guardian dismissed, another action replaced it).
 */
export class Action {
    readonly name: string;
    /** Total length in ticks; the action ends once this many ticks have passed. */
    readonly length: number;
    readonly startTick: number;
    /** Ticks since the action started, as of the last step. */
    elapsed = 0;
    finished = false;
    /** Interruptible actions (basic attacks) may be replaced by a new action at any time. */
    interruptible = false;

    private readonly events: Array<{ tick: number; fn: () => void; done: boolean }> = [];
    private readonly tickFns: Array<(t: number) => void> = [];
    private readonly endFns: Array<(reason: EndReason) => void> = [];

    constructor(name: string, length: number) {
        this.name = name;
        this.length = Math.max(0, Math.floor(length));
        this.startTick = system.currentTick;
    }

    /** Run `fn` once, `tick` ticks after the action started. */
    at(tick: number, fn: () => void): this {
        const t = Math.max(0, Math.floor(tick));
        let i = this.events.length;
        while (i > 0 && this.events[i - 1].tick > t) i--;
        this.events.splice(i, 0, { tick: t, fn, done: false }); // kept in tick order, stable for equal ticks
        return this;
    }

    /** Run `fn(index)` on ticks first, first+interval, ... up to and including `last`. */
    every(first: number, last: number, interval: number, fn: (index: number) => void): this {
        const step = Math.max(1, Math.floor(interval));
        let i = 0;
        for (let t = first; t <= last; t += step) {
            const index = i++;
            this.at(t, () => fn(index));
        }
        return this;
    }

    /** Run `fn(elapsedTicks)` on every tick the action is alive. */
    onTick(fn: (t: number) => void): this {
        this.tickFns.push(fn);
        return this;
    }

    onEnd(fn: (reason: EndReason) => void): this {
        this.endFns.push(fn);
        return this;
    }

    /** Advance to server tick `now`. Returns true while the action is still running. */
    step(now: number): boolean {
        if (this.finished) return false;
        const t = Math.max(0, now - this.startTick);
        this.elapsed = t;
        for (const ev of this.events) {
            if (ev.tick > t) break;
            if (ev.done) continue;
            ev.done = true;
            ev.fn();
            if (this.finished) return false;
        }
        for (const fn of this.tickFns) {
            fn(t);
            if (this.finished) return false;
        }
        if (t >= this.length) {
            this.finish("done");
            return false;
        }
        return true;
    }

    /** End the action now. Safe to call more than once. */
    finish(reason: EndReason): void {
        if (this.finished) return;
        this.finished = true;
        for (const fn of this.endFns) {
            try {
                fn(reason);
            } catch (e) {
                console.warn(`[astral] error while ending action ${this.name}: ${e}`);
            }
        }
    }
}
