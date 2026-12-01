import { EntityComponentTypes, EntityDamageCause, GameMode, world } from "@minecraft/server";
import { FX_FAMILY } from "./constants.js";
import { addCharge } from "./charge.js";
import { P, particle } from "./fx.js";
import { clamp, V } from "./vec.js";
/** Entity types that area attacks never touch. */
export const NEVER_HIT = [
    "minecraft:item",
    "minecraft:xp_orb",
    "minecraft:armor_stand",
    "minecraft:npc",
    "minecraft:villager",
    "minecraft:villager_v2",
    "minecraft:wandering_trader",
    "minecraft:painting",
    "minecraft:leash_knot",
    "minecraft:arrow",
    "minecraft:thrown_trident",
    "minecraft:fishing_hook",
    "minecraft:tnt",
    "minecraft:falling_block",
];
/** Bosses are damaged but never grabbed or relocated. */
const UNMOVABLE = new Set(["minecraft:ender_dragon", "minecraft:wither", "minecraft:elder_guardian", "minecraft:warden"]);
export function isMovable(e) {
    return !UNMOVABLE.has(e.typeId);
}
export function isPlayer(e) {
    return e.typeId === "minecraft:player";
}
/** Valid hostile target for `caster`: alive, damageable, not a pet of the caster, PvP-aware. */
export function isTarget(caster, e) {
    if (!e.isValid || e.id === caster.id)
        return false;
    const health = e.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0)
        return false;
    if (isPlayer(e)) {
        if (!world.gameRules.pvp)
            return false;
        const gm = e.getGameMode();
        if (gm === GameMode.Creative || gm === GameMode.Spectator)
            return false;
    }
    const tame = e.getComponent(EntityComponentTypes.Tameable);
    if (tame?.isTamed && tame.tamedToPlayerId === caster.id)
        return false;
    return true;
}
/** Enemies whose feet are within `radius` of `center` (optionally limited vertically). */
export function enemiesNear(caster, center, radius, yRange) {
    let list = [];
    try {
        list = caster.dimension.getEntities({
            location: center,
            maxDistance: radius,
            excludeFamilies: [FX_FAMILY, "inanimate"],
            excludeTypes: NEVER_HIT,
        });
    }
    catch {
        return [];
    }
    return list.filter((e) => isTarget(caster, e) && (yRange === undefined || Math.abs(e.location.y - center.y) <= yRange));
}
/** Distance from point p to the entity's body (vertical segment feet..head). */
export function distToBody(e, p) {
    const base = e.location;
    let top = base.y + 1.8;
    try {
        top = e.getHeadLocation().y + 0.2;
    }
    catch {
        /* fallback height */
    }
    const y = clamp(p.y, base.y, top);
    return Math.hypot(p.x - base.x, p.y - y, p.z - base.z);
}
export function bodyCenter(e) {
    try {
        const h = e.getHeadLocation();
        return { x: e.location.x, y: (e.location.y + h.y) / 2, z: e.location.z };
    }
    catch {
        return V.up(e.location, 0.9);
    }
}
/** Deals elemental damage credited to the caster, with knockback, effects and FX. */
export function strike(caster, target, amount, opts = {}) {
    if (!target.isValid)
        return false;
    let ok = false;
    try {
        ok = target.applyDamage(Math.max(0.5, amount), { cause: EntityDamageCause.entityAttack, damagingEntity: caster });
    }
    catch {
        ok = false;
    }
    if (!target.isValid)
        return ok;
    if (opts.knock)
        knock(target, opts.knock);
    for (const [id, ticks, amp] of opts.effects ?? []) {
        try {
            target.addEffect(id, ticks, { amplifier: amp, showParticles: false });
        }
        catch {
            /* immune */
        }
    }
    if (opts.spark !== false)
        particle(target.dimension, P.hitSpark, bodyCenter(target));
    if (ok && opts.charge !== false)
        addCharge(caster, Math.min(amount, 14) * 0.9);
    return ok;
}
export function knock(target, k) {
    const d = V.flat(k.dir);
    try {
        target.applyKnockback({ x: d.x * k.horizontal, z: d.z * k.horizontal }, k.vertical);
    }
    catch {
        /* some entities reject knockback */
    }
}
