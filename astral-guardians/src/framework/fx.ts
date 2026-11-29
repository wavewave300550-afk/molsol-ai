import { Dimension, Entity, MolangVariableMap, Player, Vector3 } from "@minecraft/server";
import { add, distance, isFiniteVec, normalize, scale, sub } from "./math.js";

/**
 * Thin, failure-proof wrappers around particles and sounds. World calls throw when a location is
 * in an unloaded chunk or outside the world; a missed effect must never break gameplay logic.
 */

export function particle(dim: Dimension, id: string, loc: Vector3, vars?: MolangVariableMap): void {
    if (!isFiniteVec(loc)) return;
    try {
        dim.spawnParticle(id, loc, vars);
    } catch {
        /* unloaded chunk */
    }
}

/** Play a positioned sound for everyone nearby. */
export function sound(dim: Dimension, id: string, loc: Vector3, volume = 1, pitch = 1): void {
    if (!isFiniteVec(loc)) return;
    try {
        dim.playSound(id, loc, { volume, pitch });
    } catch {
        /* unloaded chunk */
    }
}

/** Play a sound only this player hears. */
export function soundTo(player: Player, id: string, volume = 1, pitch = 1): void {
    try {
        player.playSound(id, { volume, pitch });
    } catch {
        /* player went away */
    }
}

/** Stop one sound event for a player (there is no script API for this, so it goes through /stopsound). */
export function stopSound(player: Player, id: string): void {
    try {
        player.runCommand(`stopsound @s ${id}`);
    } catch {
        /* player went away */
    }
}

/** Stop a sound for every player within `range` blocks of a location. */
export function stopSoundNear(dim: Dimension, loc: Vector3, range: number, id: string): void {
    let players: Player[];
    try {
        players = dim.getPlayers({ location: loc, maxDistance: range });
    } catch {
        return;
    }
    for (const p of players) stopSound(p, id);
}

/** Lay a particle every `spacing` blocks from a to b (at most `max` of them). */
export function line(dim: Dimension, id: string, a: Vector3, b: Vector3, spacing = 0.6, max = 32): void {
    const len = distance(a, b);
    if (!(len > 0.01)) return;
    const dir = normalize(sub(b, a));
    const n = Math.min(max, Math.max(1, Math.floor(len / spacing)));
    const step = len / n;
    for (let i = 0; i <= n; i++) particle(dim, id, add(a, scale(dir, i * step)));
}

export function molang(values: Record<string, number>): MolangVariableMap {
    const m = new MolangVariableMap();
    for (const k of Object.keys(values)) m.setFloat(`variable.${k}`, values[k]);
    return m;
}

/** Approximate centre of an entity's body. */
export function bodyCenter(e: Entity): Vector3 {
    const loc = e.location;
    let headY = loc.y + 1;
    try {
        headY = e.getHeadLocation().y;
    } catch {
        /* keep the estimate */
    }
    return { x: loc.x, y: (loc.y + headY) / 2, z: loc.z };
}
