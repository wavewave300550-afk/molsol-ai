import { Dimension, Entity, Player, Vector3, system } from "@minecraft/server";
import { CONFIG } from "../config.js";
import { targetsOnLine } from "./combat.js";
import { freeze } from "./freeze.js";
import { bodyCenter } from "./fx.js";
import { add, distance, length, normalize, rayReach, scale, sub } from "./math.js";

/**
 * Helper entities abilities bring into the world.
 *
 *  - props: scenery with a lifetime (a falling monument). Purely visual; the script decides when
 *    and whom they hurt.
 *  - shots: script-driven projectiles. They are ordinary entities pushed along at constant velocity,
 *    and every tick the segment they just covered is swept for targets and blocks. Because they are
 *    real entities, the time-freeze service can hang them in mid-air like anything else - and they
 *    simply carry on when time resumes. A shot never strikes something that stands in stopped time:
 *    it stops just short of it and waits.
 *
 * Every helper entity must carry the `astral_prop` family (shots additionally `astral_projectile`);
 * the framework's sweeper removes any such entity that is not tracked here.
 */

interface Prop {
    entity: Entity;
    expires: number;
}

export interface ShotOptions {
    /** Ticks the shot may fly (time spent frozen does not count). */
    lifetime: number;
    /** Hit radius around the flight path. */
    radius: number;
    /** A target was struck; the shot is removed afterwards. */
    onHit(target: Entity, at: Vector3): void;
    /** The shot ran into a block; it is removed afterwards. */
    onBlock?(at: Vector3): void;
    /** Keep flying after a hit; every target is struck once. Such a shot does not wait for frozen targets. */
    pierce?: boolean;
    /** Pass through blocks. */
    ignoreBlocks?: boolean;
    /** The shot reached the end of its lifetime (called with its last position, before it is removed). */
    onExpire?(at: Vector3): void;
}

interface Shot extends Prop {
    owner: Player;
    velocity: Vector3;
    last: Vector3;
    opts: ShotOptions;
    /** "impulse": the engine carries it; "teleport": the engine would not, so the script moves it. */
    mode: "impulse" | "teleport";
    /** Consecutive ticks it failed to cover the distance it was pushed. */
    stalled: number;
    /** A target standing in stopped time: the shot hangs in front of it until time moves again. */
    waitingFor?: Entity;
    /** Targets a piercing shot has already struck. */
    struck?: Set<string>;
}

export interface DroneOptions {
    /** Ticks the drone may live (time spent frozen does not count). */
    lifetime: number;
    /**
     * Called every tick with the drone and its age. Return where it should be next (it is moved
     * there by the script, so it goes exactly where it is told), `undefined` to stay put, or
     * `null` to remove it now.
     */
    onTick(drone: Entity, age: number): Vector3 | undefined | null;
    /** The drone's lifetime ran out (not called when `onTick` returned null). */
    onExpire?(at: Vector3): void;
}

interface Drone extends Prop {
    owner: Player;
    born: number;
    opts: DroneOptions;
}

const props = new Map<string, Prop>();
const shots = new Map<string, Shot>();
const drones = new Map<string, Drone>();

export function isTrackedProp(id: string): boolean {
    return props.has(id) || shots.has(id) || drones.has(id);
}

export function trackedCount(): number {
    return props.size + shots.size + drones.size;
}

function discard(e: Entity): void {
    try {
        if (e.isValid) e.remove();
    } catch {
        /* already gone */
    }
}

/** Spawn a scenery entity that removes itself after `lifetime` ticks. */
export function spawnProp(dim: Dimension, type: string, loc: Vector3, lifetime: number, yaw = 0): Entity | undefined {
    try {
        const e = dim.spawnEntity(type, loc, { initialRotation: yaw });
        props.set(e.id, { entity: e, expires: system.currentTick + Math.max(1, Math.floor(lifetime)) });
        return e;
    } catch (err) {
        if (CONFIG.debug) console.warn(`[astral] could not spawn prop ${type}: ${err}`);
        return undefined;
    }
}

/** Launch a script-driven projectile for `owner`. `velocity` is in blocks per tick. */
export function launchShot(owner: Player, type: string, loc: Vector3, velocity: Vector3, opts: ShotOptions): Entity | undefined {
    try {
        const e = owner.dimension.spawnEntity(type, loc);
        e.applyImpulse(velocity);
        shots.set(e.id, {
            entity: e,
            owner,
            velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
            last: { x: loc.x, y: loc.y, z: loc.z },
            expires: system.currentTick + Math.max(1, Math.floor(opts.lifetime)),
            opts,
            mode: "impulse",
            stalled: 0,
        });
        return e;
    } catch (err) {
        if (CONFIG.debug) console.warn(`[astral] could not launch ${type}: ${err}`);
        return undefined;
    }
}

/**
 * Launch a script-steered helper entity for `owner` (a seeker, a familiar ...). Unlike a shot it has
 * no fixed course: every tick it asks where to go.
 */
export function launchDrone(owner: Player, type: string, loc: Vector3, opts: DroneOptions): Entity | undefined {
    try {
        const e = owner.dimension.spawnEntity(type, loc);
        const now = system.currentTick;
        drones.set(e.id, { entity: e, owner, born: now, expires: now + Math.max(1, Math.floor(opts.lifetime)), opts });
        return e;
    } catch (err) {
        if (CONFIG.debug) console.warn(`[astral] could not launch ${type}: ${err}`);
        return undefined;
    }
}

/** Remove a prop, shot or drone before its time. */
export function removeProp(e: Entity): void {
    props.delete(e.id);
    shots.delete(e.id);
    drones.delete(e.id);
    discard(e);
}

function stepDrone(d: Drone, now: number): boolean {
    const e = d.entity;
    if (!e.isValid) return false;
    if (!d.owner.isValid) {
        discard(e);
        return false;
    }
    if (freeze.isFrozen(e)) {
        d.expires++;
        d.born++;
        return true;
    }
    if (now >= d.expires) {
        d.opts.onExpire?.({ ...e.location });
        discard(e);
        return false;
    }
    const cur = e.location;
    const next = d.opts.onTick(e, now - d.born);
    if (next === null) {
        discard(e);
        return false;
    }
    if (next && e.isValid) {
        const step = sub(next, cur);
        const turn = Math.hypot(step.x, step.z) > 0.01 ? { rotation: { x: 0, y: (Math.atan2(-step.x, step.z) * 180) / Math.PI } } : {};
        try {
            e.teleport(next, turn);
        } catch {
            // it has wandered to where the world is not loaded (or out of it): it ends there, quietly
            discard(e);
            return false;
        }
    }
    return e.isValid;
}

/** Sweep one stretch of flight. Returns true if the shot ended there, or parked in front of a frozen target. */
function sweep(s: Shot, from: Vector3, to: Vector3): boolean {
    if (s.opts.pierce) {
        const seen = (s.struck ??= new Set<string>());
        for (const t of targetsOnLine(s.owner, from, to, s.opts.radius, 6, false)) {
            if (seen.has(t.id)) continue;
            seen.add(t.id);
            s.opts.onHit(t, bodyCenter(t));
        }
        return s.opts.ignoreBlocks ? false : blocked(s, from, to);
    }
    // a volley singles nobody out: villagers are spared
    const hit = targetsOnLine(s.owner, from, to, s.opts.radius, 1, false)[0];
    if (hit) {
        if (freeze.isFrozen(hit)) {
            s.waitingFor = hit;
            return true;
        }
        s.opts.onHit(hit, bodyCenter(hit));
        return true;
    }
    return s.opts.ignoreBlocks ? false : blocked(s, from, to);
}

/** Did the shot run into a block on this stretch? */
function blocked(s: Shot, from: Vector3, to: Vector3): boolean {
    const span = distance(from, to);
    if (span <= 0.05) return false;
    let at: Vector3 | undefined;
    try {
        // The engine takes maxDistance in whole blocks (see rayReach): a stretch of 0.8 blocks would be
        // searched over 0, one of 1.95 over 1. Search the next whole block and measure the hit instead.
        const hit = s.entity.dimension.getBlockFromRay(from, normalize(sub(to, from)), {
            maxDistance: rayReach(span),
            includeLiquidBlocks: false,
            includePassableBlocks: false,
        });
        if (hit) {
            const point = add(hit.block.location, hit.faceLocation);
            if (distance(from, point) <= span + 0.01) at = point;
        }
    } catch {
        /* outside the loaded world: let it expire */
    }
    if (!at) return false;
    s.opts.onBlock?.(at);
    return true;
}

/** Hang the shot at `at`, just short of the frozen target it would have struck. */
function park(s: Shot, at: Vector3): boolean {
    try {
        s.entity.teleport(at);
        s.entity.clearVelocity();
    } catch {
        discard(s.entity);
        return false;
    }
    s.last = { x: at.x, y: at.y, z: at.z };
    return true;
}

function stepShot(s: Shot, now: number): boolean {
    const e = s.entity;
    if (!e.isValid) return false;
    if (freeze.isFrozen(e)) {
        s.expires++; // hanging in stopped time
        s.stalled = 0;
        return true;
    }
    const cur = e.location;
    if (!s.owner.isValid) {
        discard(e);
        return false;
    }
    if (s.waitingFor) {
        if (s.waitingFor.isValid && freeze.isFrozen(s.waitingFor)) {
            s.expires++;
            try {
                e.clearVelocity();
            } catch {
                /* gone: noticed next tick */
            }
            return true;
        }
        // time moves again: carry on from where it hung
        s.waitingFor = undefined;
        s.stalled = 0;
        s.last = { x: cur.x, y: cur.y, z: cur.z };
        try {
            e.applyImpulse(s.velocity);
        } catch {
            discard(e);
            return false;
        }
        return true;
    }
    if (now >= s.expires) {
        try {
            s.opts.onExpire?.({ x: cur.x, y: cur.y, z: cur.z });
        } catch (err) {
            console.warn(`[astral] shot onExpire failed: ${err}`);
        }
        discard(e);
        return false;
    }
    const speed = length(s.velocity);
    const dir = normalize(s.velocity);

    if (s.mode === "teleport") {
        const next = add(cur, s.velocity);
        if (sweep(s, cur, add(next, scale(dir, 0.35)))) {
            if (s.waitingFor) return park(s, cur);
            discard(e);
            return false;
        }
        try {
            e.teleport(next);
        } catch {
            discard(e);
            return false;
        }
        s.last = next;
        return true;
    }

    const step = sub(cur, s.last);
    if (sweep(s, s.last, add(cur, scale(length(step) > 1e-4 ? normalize(step) : dir, 0.35)))) {
        if (s.waitingFor) return park(s, s.last);
        discard(e);
        return false;
    }
    // Did the engine carry it as far as it was pushed? If not (some servers damp scripted impulses),
    // stop relying on physics and move it by hand, like the guardian mover does.
    if (length(step) < speed * 0.3) {
        if (++s.stalled >= 3) s.mode = "teleport";
    } else {
        s.stalled = 0;
    }
    s.last = { x: cur.x, y: cur.y, z: cur.z };
    try {
        e.clearVelocity();
        e.applyImpulse(s.velocity); // constant speed: the engine's drag is undone every tick
    } catch {
        discard(e);
        return false;
    }
    return true;
}

export function tickProps(now: number): void {
    if (props.size === 0 && shots.size === 0 && drones.size === 0) return;
    for (const [id, d] of drones) {
        let alive = false;
        try {
            alive = stepDrone(d, now);
        } catch (err) {
            console.warn(`[astral] drone failed: ${err}`);
            discard(d.entity);
        }
        if (!alive) drones.delete(id);
    }
    for (const [id, p] of props) {
        if (!p.entity.isValid) props.delete(id);
        else if (now >= p.expires) {
            discard(p.entity);
            props.delete(id);
        }
    }
    for (const [id, s] of shots) {
        let alive = false;
        try {
            alive = stepShot(s, now);
        } catch (err) {
            console.warn(`[astral] shot failed: ${err}`);
            discard(s.entity);
        }
        if (!alive) shots.delete(id);
    }
}

/** Remove every helper entity owned by a player (they left, or their guardian was dismissed for good). */
export function clearShotsOf(ownerId: string): void {
    for (const [id, d] of drones) {
        if (d.owner.id !== ownerId) continue;
        discard(d.entity);
        drones.delete(id);
    }
    for (const [id, s] of shots) {
        if (s.owner.id !== ownerId) continue;
        discard(s.entity);
        shots.delete(id);
    }
}
