import { EntityComponentTypes, world } from "@minecraft/server";
import { bodyCenter, enemiesNear, isTarget, strike } from "../../core/combat.js";
import { ENTITY, PROP } from "../../core/constants.js";
import { P, particle, shake, sound, S } from "../../core/fx.js";
import { moveFx, removeFx, setIntProp, setPhase, spawnFx } from "../../core/fxEntities.js";
import { groundAt } from "../../core/terrain.js";
import { V } from "../../core/vec.js";
import { EARTH_ITEMS } from "./shared.js";
/** Players currently wearing Lithic Armor. */
const active = new Map();
let reflecting = false;
function isAlive(p) {
    const h = p.getComponent(EntityComponentTypes.Health);
    return !!h && h.currentValue > 0;
}
function* armorRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const wards = stage >= 3 ? 3 : 2;
    const duration = stage >= 5 ? 300 : 240;
    const entity = spawnFx(dim, ENTITY.armor, player.location, player.getRotation().y);
    if (!entity)
        return;
    const st = { entity, wards, maxWards: wards, power, detonate: false, dim };
    active.set(player.id, st);
    let endedEarly = false;
    try {
        setIntProp(entity, PROP.integrity, wards);
        // Assembly: stone is drawn up out of the ground and snaps into plates.
        const feet = groundAt(dim, player.location, 1, 3);
        sound(dim, S.armorAssemble, player.location);
        particle(dim, P.converge, V.up(player.location, 1.1), { scale: 1.4, radius: 2.4 });
        particle(dim, P.convergeGlow, V.up(player.location, 1.2), { scale: 1, radius: 1.8 });
        particle(dim, P.dustRing, V.up(feet, 0.06), { radius: 2.4, life: 0.6 });
        particle(dim, P.crack, V.up(feet, 0.04), { size: 1.6, life: 3 });
        particle(dim, P.pebbles, V.up(feet, 0.2), { scale: 1 });
        try {
            player.addEffect("resistance", duration, { amplifier: 1, showParticles: false });
            player.addEffect("absorption", duration, { amplifier: stage >= 3 ? 1 : 0, showParticles: false });
        }
        catch {
            /* effect blocked */
        }
        for (let t = 0; t < duration; t++) {
            if (!player.isValid || !isAlive(player) || player.dimension.id !== dim.id) {
                endedEarly = true;
                break;
            }
            if (st.detonate || st.wards <= 0) {
                endedEarly = true;
                break;
            }
            // Follow the wearer; leading by velocity hides network latency.
            const v = player.getVelocity();
            moveFx(entity, V.add(player.location, V.scale({ x: v.x, y: 0, z: v.z }, 1.6)), player.getRotation().y);
            if (t === 18)
                shake(dim, player.location, 4, 0.2, 0.25);
            yield 1;
        }
        // Shatter burst: plates explode outward; unspent wards add damage.
        const at = player.isValid ? player.location : entity.location;
        setPhase(entity, 2);
        sound(dim, S.armorShatter, at);
        particle(dim, P.shards, V.up(at, 1.1), { scale: 1.3 });
        particle(dim, P.flash, V.up(at, 1.0), { scale: 1.3 });
        particle(dim, P.shockwave, V.up(at, 0.15), { radius: 3.6, life: 0.4 });
        particle(dim, P.dustRing, V.up(at, 0.08), { radius: 3.2, life: 0.5 });
        shake(dim, at, 8, 0.3, 0.3);
        if (player.isValid) {
            const dmg = (5 + st.wards * 2) * power;
            for (const e of enemiesNear(player, at, 3.8, 3)) {
                strike(player, e, dmg, { knock: { dir: V.sub(e.location, at), horizontal: 1.15, vertical: 0.38 } });
            }
            if (endedEarly) {
                try {
                    player.removeEffect("resistance");
                    player.removeEffect("absorption");
                }
                catch {
                    /* already gone */
                }
            }
        }
        yield 9;
    }
    finally {
        active.delete(player.id);
        removeFx(entity);
    }
}
/** Every hit taken knocks a ward loose and lashes the attacker with stone. */
function onWearerHurt(player, attacker) {
    const st = active.get(player.id);
    if (!st || st.wards <= 0)
        return;
    st.wards--;
    setIntProp(st.entity, PROP.integrity, st.wards);
    const chest = bodyCenter(player);
    sound(st.dim, S.armorHit, chest, 1, 0.9 + st.wards * 0.08);
    particle(st.dim, P.shards, chest, { scale: 0.45 });
    particle(st.dim, P.hitSpark, chest);
    if (!attacker || reflecting || !attacker.isValid || attacker.id === player.id)
        return;
    if (!isTarget(player, attacker) || V.dist(attacker.location, player.location) > 6)
        return;
    reflecting = true;
    try {
        strike(player, attacker, 3 * st.power, {
            knock: { dir: V.sub(attacker.location, player.location), horizontal: 0.9, vertical: 0.3 },
            effects: [["slowness", 40, 0]],
        });
    }
    finally {
        reflecting = false;
    }
}
export const lithicArmor = {
    id: "earth.lithic_armor",
    slot: 3,
    name: "Lithic Armor",
    itemId: EARTH_ITEMS.armor.item,
    cooldownCategory: EARTH_ITEMS.armor.category,
    icon: EARTH_ITEMS.armor.icon,
    summary: "Assemble articulated stone armor that blocks, punishes and bursts.",
    details: [
        "§7Stone plates fly up and lock around you:",
        "§7Resistance II + stone plating for 12s.",
        "§7Orbiting wards absorb hits and lash out",
        "§7at attackers. §eUse again§7 to detonate.",
        "§8Stage III: third ward. Stage V: 15s.",
    ],
    baseCooldown: 440,
    cast: (ctx) => armorRoutine(ctx),
    recast: (ctx) => {
        const st = active.get(ctx.player.id);
        if (!st)
            return false;
        st.detonate = true;
        return true;
    },
};
export function initLithicArmor() {
    world.afterEvents.entityHurt.subscribe((ev) => {
        const p = ev.hurtEntity;
        if (p.typeId !== "minecraft:player" || ev.damage < 1 || !active.has(p.id))
            return;
        onWearerHurt(p, ev.damageSource.damagingEntity);
    });
}
