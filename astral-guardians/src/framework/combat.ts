import { Entity, EntityDamageCause, GameMode, Player, Vector3, system } from "@minecraft/server";
import { CONFIG, IGNORED_FAMILIES, PROTECTED_FAMILIES } from "../config.js";
import { freeze, pvpEnabled } from "./freeze.js";
import { bodyCenter } from "./fx.js";
import { dot, horizontal, length, normalize, pointSegment, rayReach, sub } from "./math.js";

/**
 * Targeting and damage rules shared by every guardian.
 *
 * Vanilla gives a mob half a second of invulnerability after each hit, which would swallow a
 * rapid barrage. `dealDamage(..., { pierce: true })` therefore falls back to lowering health
 * directly when a hit is refused *because the target was hurt a moment ago* - never when the
 * target is immune for another reason - and always leaves the killing blow to a real, attributed
 * hit so drops and experience behave normally.
 */

const HURT_COOLDOWN = 10;
const lastHurt = new Map<string, number>();
const finishing = new Set<string>();

/** Record that an entity actually took damage this tick (wired to the entityHurt after-event). */
export function noteHurt(entity: Entity): void {
    lastHurt.set(entity.id, system.currentTick);
}

export function pruneHurtLog(now: number): void {
    for (const [id, t] of lastHurt) if (now - t > 40) lastHurt.delete(id);
}

/**
 * May `owner`'s guardian hurt `e`?
 * `direct` is true when the owner singled the entity out (hit it, or aimed straight at it), which
 * lifts the protection of villagers and golems - never that of tamed animals.
 */
export function isValidTarget(owner: Player, e: Entity, direct = false): boolean {
    if (!e.isValid || e.id === owner.id) return false;
    try {
        const health = e.getComponent("minecraft:health");
        if (!health || !(health.currentValue > 0)) return false;
        const fam = e.getComponent("minecraft:type_family");
        if (fam) {
            for (const f of IGNORED_FAMILIES) if (fam.hasTypeFamily(f)) return false;
            if (!direct && CONFIG.protectVillagers) {
                for (const f of PROTECTED_FAMILIES) if (fam.hasTypeFamily(f)) return false;
            }
        }
        if (e.typeId === "minecraft:player") {
            if (!pvpEnabled()) return false;
            const mode = (e as Player).getGameMode();
            if (mode === GameMode.Creative || mode === GameMode.Spectator) return false;
        } else if (CONFIG.protectTamed && e.hasComponent("minecraft:is_tamed")) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
}

/** Valid targets inside a cone, nearest first. `minDot` is the cosine of the half-angle. */
export function targetsInCone(owner: Player, origin: Vector3, dir: Vector3, range: number, minDot: number,
                              max = 8, direct = false): Entity[] {
    let list: Entity[];
    try {
        list = owner.dimension.getEntities({ location: origin, maxDistance: range + 2 });
    } catch {
        return [];
    }
    const d = normalize(dir);
    const out: Array<{ e: Entity; dist: number }> = [];
    for (const e of list) {
        if (!isValidTarget(owner, e, direct)) continue;
        const to = sub(bodyCenter(e), origin);
        const dist = length(to);
        if (dist > range + 0.6) continue;
        if (dist > 0.9 && dot(normalize(to), d) < minDot) continue;
        out.push({ e, dist });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out.slice(0, max).map((o) => o.e);
}

/** Valid targets whose body centre lies within `radius` of a point, nearest first. */
export function targetsInRadius(owner: Player, center: Vector3, radius: number, max = 16): Entity[] {
    let list: Entity[];
    try {
        list = owner.dimension.getEntities({ location: center, maxDistance: radius + 2 });
    } catch {
        return [];
    }
    const out: Array<{ e: Entity; dist: number }> = [];
    for (const e of list) {
        if (!isValidTarget(owner, e, false)) continue;
        const dist = length(sub(bodyCenter(e), center));
        if (dist <= radius) out.push({ e, dist });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out.slice(0, max).map((o) => o.e);
}

/** Valid targets within `radius` of the segment a-b, ordered along the segment. */
export function targetsOnLine(owner: Player, a: Vector3, b: Vector3, radius: number, max = 12, direct = true): Entity[] {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    const half = length(sub(b, a)) / 2;
    let list: Entity[];
    try {
        list = owner.dimension.getEntities({ location: mid, maxDistance: half + radius + 2 });
    } catch {
        return [];
    }
    const out: Array<{ e: Entity; t: number }> = [];
    for (const e of list) {
        if (!isValidTarget(owner, e, direct)) continue;
        const hit = pointSegment(bodyCenter(e), a, b);
        if (hit.dist <= radius) out.push({ e, t: hit.t });
    }
    out.sort((x, y) => x.t - y.t);
    return out.slice(0, max).map((o) => o.e);
}

/** The entity under the owner's crosshair, with a little aim assistance. */
export function aimTarget(owner: Player, range: number): Entity | undefined {
    try {
        // whole blocks only for the engine (see rayReach); the real range is enforced on the hit distance
        let best: Entity | undefined;
        let bestDistance = 0;
        for (const hit of owner.getEntitiesFromViewDirection({ maxDistance: rayReach(range) })) {
            const d = typeof hit.distance === "number" ? hit.distance : 0;
            if (d > range || (best && d >= bestDistance)) continue;
            if (!isValidTarget(owner, hit.entity, true)) continue;
            best = hit.entity;
            bestDistance = d;
        }
        if (best) return best;
    } catch {
        /* fall through to the cone */
    }
    return targetsInCone(owner, owner.getHeadLocation(), owner.getViewDirection(), range, 0.965, 1, true)[0];
}

export interface HitOptions {
    /** Land even while the target is inside its post-hit invulnerability window. */
    pierce?: boolean;
    /** Push the target: horizontal direction (need not be normalised), strengths in vanilla knockback units. */
    knockback?: { dir: Vector3; h: number; v: number };
    /** Cancel the knockback the hit itself causes, so the target stays where it is (barrages). */
    pin?: boolean;
    cause?: EntityDamageCause;
}

/** Hurt `target` on behalf of `owner`. Returns true when the hit counted. */
export function dealDamage(owner: Player, target: Entity, amount: number, opt: HitOptions = {}): boolean {
    if (!target.isValid || !(amount > 0)) return false;
    const kb = opt.knockback;
    if (freeze.isFrozen(target)) {
        // stopped time: the blow is banked and lands when time resumes
        const d = kb ? normalize(horizontal(kb.dir), { x: 0, y: 0, z: 0 }) : undefined;
        return freeze.storeDamage(target, amount, owner, d && kb ? { x: d.x * kb.h, z: d.z * kb.h, y: kb.v } : undefined);
    }
    let applied = false;
    try {
        applied = target.applyDamage(amount, { cause: opt.cause ?? EntityDamageCause.entityAttack, damagingEntity: owner });
    } catch {
        applied = false;
    }
    if (applied && target.isValid) {
        noteHurt(target);
        if (opt.pin && !kb) {
            try {
                target.clearVelocity();
            } catch {
                /* cannot be stopped */
            }
        }
    }
    if (!applied && opt.pierce && target.isValid && target.typeId !== "minecraft:player") {
        applied = pierce(owner, target, amount);
    }
    if (applied && kb && target.isValid) knockback(target, kb.dir, kb.h, kb.v);
    return applied;
}

function pierce(owner: Player, target: Entity, amount: number): boolean {
    const hurtAt = lastHurt.get(target.id);
    if (hurtAt === undefined || system.currentTick - hurtAt > HURT_COOLDOWN) return false; // immune, not merely recovering
    try {
        const hp = target.getComponent("minecraft:health");
        if (!hp) return false;
        const cur = hp.currentValue;
        if (!(cur > 0)) return false;
        if (cur - amount >= 1) {
            hp.setCurrentValue(cur - amount);
            return true;
        }
        hp.setCurrentValue(Math.min(cur, 1));
        finishOff(owner, target, Math.max(2, amount));
        return true;
    } catch {
        return false;
    }
}

/** Deliver the killing blow as a real hit as soon as the target can be hurt again. */
function finishOff(owner: Player, target: Entity, amount: number, attempt = 0): void {
    if (attempt === 0) {
        if (finishing.has(target.id)) return;
        finishing.add(target.id);
    }
    const id = target.id;
    system.runTimeout(() => {
        let done = true;
        try {
            if (target.isValid) {
                const by = owner.isValid ? owner : undefined;
                const ok = target.applyDamage(amount, by ? { cause: EntityDamageCause.entityAttack, damagingEntity: by }
                    : { cause: EntityDamageCause.magic });
                if (!ok && target.isValid && attempt < 3) {
                    done = false;
                    finishOff(owner, target, amount, attempt + 1);
                }
            }
        } catch {
            /* gone */
        }
        if (done) finishing.delete(id);
    }, attempt === 0 ? HURT_COOLDOWN : 4);
}

export function knockback(target: Entity, dir: Vector3, h: number, v: number): void {
    try {
        const d = normalize(horizontal(dir), { x: 0, y: 0, z: 0 });
        target.applyKnockback({ x: d.x * h, z: d.z * h }, v);
    } catch {
        /* some entities cannot be knocked back */
    }
}

/** Apply a status effect without ever throwing (bosses and odd entities refuse some effects). */
export function tryEffect(target: Entity, effect: string, ticks: number, amplifier = 0): void {
    if (freeze.isFrozen(target)) return;
    try {
        target.addEffect(effect, Math.max(1, Math.floor(ticks)), { amplifier, showParticles: false });
    } catch {
        /* refused */
    }
}
