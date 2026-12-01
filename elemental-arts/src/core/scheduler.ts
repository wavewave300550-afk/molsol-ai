import { system } from "@minecraft/server";
import { log } from "./constants.js";

/**
 * Coroutine scheduler used for all ability choreography.
 *
 * A routine is a generator that yields the number of ticks to wait before it is
 * resumed (`yield 1` = next tick, `yield` alone = next tick). Cancelling a
 * routine calls `return()` on it, so `finally` blocks always run: abilities use
 * them to remove their effect entities no matter how they end (normal end,
 * owner left, error, world shutdown sweep).
 */
export type Routine = Generator<number | undefined | void, void, unknown>;

interface Task {
  id: number;
  gen: Routine;
  wake: number;
  owner?: string;
  label: string;
}

class Scheduler {
  private tasks = new Map<number, Task>();
  private nextId = 1;

  start(label: string, gen: Routine, owner?: string): number {
    const id = this.nextId++;
    const task: Task = { id, gen, wake: system.currentTick, owner, label };
    this.tasks.set(id, task);
    this.step(task, system.currentTick);
    return id;
  }

  isRunning(id: number | undefined): boolean {
    return id !== undefined && this.tasks.has(id);
  }

  cancel(id: number | undefined): void {
    if (id === undefined) return;
    const task = this.tasks.get(id);
    if (!task) return;
    this.tasks.delete(id);
    try {
      task.gen.return();
    } catch (e) {
      log(`cleanup of ${task.label} failed:`, e);
    }
  }

  cancelOwner(owner: string): void {
    for (const task of [...this.tasks.values()]) {
      if (task.owner === owner) this.cancel(task.id);
    }
  }

  count(): number {
    return this.tasks.size;
  }

  tick(now: number): void {
    for (const task of [...this.tasks.values()]) {
      if (task.wake <= now && this.tasks.has(task.id)) this.step(task, now);
    }
  }

  private step(task: Task, now: number): void {
    try {
      const r = task.gen.next();
      if (r.done) {
        this.tasks.delete(task.id);
        return;
      }
      const wait = typeof r.value === "number" ? Math.max(1, Math.floor(r.value)) : 1;
      task.wake = now + wait;
    } catch (e) {
      this.tasks.delete(task.id);
      log(`routine ${task.label} crashed:`, e);
      try {
        task.gen.return();
      } catch {
        /* already finished */
      }
    }
  }
}

export const scheduler = new Scheduler();

export function startScheduler(): void {
  system.runInterval(() => scheduler.tick(system.currentTick), 1);
}
