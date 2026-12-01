import { system } from "@minecraft/server";
import { log } from "./constants.js";
class Scheduler {
    constructor() {
        this.tasks = new Map();
        this.nextId = 1;
    }
    start(label, gen, owner) {
        const id = this.nextId++;
        const task = { id, gen, wake: system.currentTick, owner, label };
        this.tasks.set(id, task);
        this.step(task, system.currentTick);
        return id;
    }
    isRunning(id) {
        return id !== undefined && this.tasks.has(id);
    }
    cancel(id) {
        if (id === undefined)
            return;
        const task = this.tasks.get(id);
        if (!task)
            return;
        this.tasks.delete(id);
        try {
            task.gen.return();
        }
        catch (e) {
            log(`cleanup of ${task.label} failed:`, e);
        }
    }
    cancelOwner(owner) {
        for (const task of [...this.tasks.values()]) {
            if (task.owner === owner)
                this.cancel(task.id);
        }
    }
    count() {
        return this.tasks.size;
    }
    tick(now) {
        for (const task of [...this.tasks.values()]) {
            if (task.wake <= now && this.tasks.has(task.id))
                this.step(task, now);
        }
    }
    step(task, now) {
        try {
            const r = task.gen.next();
            if (r.done) {
                this.tasks.delete(task.id);
                return;
            }
            const wait = typeof r.value === "number" ? Math.max(1, Math.floor(r.value)) : 1;
            task.wake = now + wait;
        }
        catch (e) {
            this.tasks.delete(task.id);
            log(`routine ${task.label} crashed:`, e);
            try {
                task.gen.return();
            }
            catch {
                /* already finished */
            }
        }
    }
}
export const scheduler = new Scheduler();
export function startScheduler() {
    system.runInterval(() => scheduler.tick(system.currentTick), 1);
}
