import { system, world } from "@minecraft/server";
import { FX_FAMILY, PROP } from "./constants.js";
/**
 * Effect entities (boulders, spires, the stone hand...) are purely visual
 * carriers: they never collide, cannot be hurt and never change terrain.
 * Every one is tracked here; anything with the effect family that is NOT
 * tracked (e.g. left behind when a world was closed mid-ability) is removed by
 * a periodic sweep, and each entity also has a behaviour-side despawn timer.
 */
const live = new Map();
export function spawnFx(dim, type, at, yaw = 0) {
    try {
        const e = dim.spawnEntity(type, at, { initialRotation: yaw });
        live.set(e.id, e);
        return e;
    }
    catch {
        return undefined;
    }
}
export function alive(e) {
    return !!e && e.isValid;
}
export function setPhase(e, phase) {
    if (!alive(e))
        return;
    try {
        e.setProperty(PROP.phase, phase);
    }
    catch {
        /* entity unloading */
    }
}
export function setIntProp(e, prop, value) {
    if (!alive(e))
        return;
    try {
        e.setProperty(prop, value);
    }
    catch {
        /* entity unloading */
    }
}
/** Float properties (e.g. the Water Jet's length and pitch) use the same call. */
export const setFloatProp = setIntProp;
export function moveFx(e, at, yaw) {
    if (!alive(e))
        return;
    try {
        if (yaw === undefined)
            e.teleport(at);
        else
            e.teleport(at, { rotation: { x: 0, y: yaw } });
    }
    catch {
        /* entity unloading */
    }
}
export function removeFx(e) {
    if (!e)
        return;
    live.delete(e.id);
    try {
        if (e.isValid)
            e.remove();
    }
    catch {
        /* already gone */
    }
}
/** Removes after `ticks` without needing a routine. */
export function removeFxLater(e, ticks) {
    if (!e)
        return;
    system.runTimeout(() => removeFx(e), ticks);
}
export function liveFxCount() {
    return live.size;
}
function sweep() {
    for (const id of ["overworld", "nether", "the_end"]) {
        let dim;
        try {
            dim = world.getDimension(id);
        }
        catch {
            continue;
        }
        let found = [];
        try {
            found = dim.getEntities({ families: [FX_FAMILY] });
        }
        catch {
            continue;
        }
        for (const e of found) {
            if (!live.has(e.id)) {
                try {
                    e.remove();
                }
                catch {
                    /* ignore */
                }
            }
        }
    }
    for (const [id, e] of live)
        if (!e.isValid)
            live.delete(id);
}
export function startFxSweeper() {
    system.runTimeout(sweep, 40);
    system.runInterval(sweep, 200);
}
