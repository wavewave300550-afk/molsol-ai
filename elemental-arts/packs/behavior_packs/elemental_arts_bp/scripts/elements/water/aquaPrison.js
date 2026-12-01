import { EntityComponentTypes } from "@minecraft/server";
import { enemiesNear, isMovable, knock, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { P, particle, shake, sound, S, splashBurst } from "../../core/fx.js";
import { removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { acquireTarget, douse, holdAt } from "../../core/targeting.js";
import { groundAt } from "../../core/terrain.js";
import { rand, V } from "../../core/vec.js";
import { WATER_ITEMS } from "./shared.js";
const RANGE = 20;
/** Sphere centre above the entity origin (22 model units). */
const CENTER = 22 / 16;
function alive(e) {
    const h = e.getComponent(EntityComponentTypes.Health);
    return e.isValid && !!h && h.currentValue > 0;
}
function* prisonRoutine(ctx, lock) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const victim = lock.entity;
    const movable = isMovable(victim);
    const base = groundAt(dim, victim.location, 2, 6);
    const center = V.up(base, CENTER);
    const sphere = spawnFx(dim, ENTITY.aquaPrison, base, rand(0, 360));
    if (!sphere)
        return;
    const duration = stage >= 4 ? 80 : 60;
    const pull = stage >= 3 ? 6.5 : 5;
    try {
        sound(dim, S.prisonForm, center);
        splashBurst(dim, center, 1.2, base);
        particle(dim, P.ripple, V.up(base, 0.07), { radius: 2.6, life: 0.8 });
        particle(dim, P.bubbles, center, { scale: 1.4 });
        strike(player, victim, 2 * power, { effects: [["slowness", duration + 20, 4], ["weakness", duration + 20, 1]], spark: false });
        douse(victim);
        for (let t = 0; t < duration; t++) {
            if (!alive(victim))
                break;
            if (movable)
                holdAt(victim, { x: base.x, y: base.y + 0.45 + Math.sin(t * 0.3) * 0.08, z: base.z });
            if (t % 10 === 9) {
                strike(player, victim, 1.6 * power, { spark: false });
                particle(dim, P.bubbles, center, { scale: 1.2 });
                particle(dim, P.sparkle, center, { scale: 0.8 });
            }
            if (t % 20 === 19)
                sound(dim, S.prisonChurn, center, 0.8, rand(0.9, 1.1));
            // The swirling sphere drags nearby enemies toward it.
            if (t % 5 === 0) {
                for (const e of enemiesNear(player, base, pull, 3)) {
                    if (e.id === victim.id)
                        continue;
                    const to = V.sub(base, e.location);
                    const tangent = { x: -to.z, y: 0, z: to.x };
                    knock(e, { dir: V.add(V.norm(to), V.scale(V.norm(tangent), 0.45)), horizontal: 0.34, vertical: 0.04 });
                }
            }
            if (t % 15 === 0)
                particle(dim, P.vortex, V.up(base, 0.2), { scale: 0.6, radius: pull * 0.6 });
            yield 1;
        }
        // Burst.
        setPhase(sphere, 1);
        sound(dim, S.prisonBurst, center);
        splashBurst(dim, center, 2.0, base);
        particle(dim, P.ripple, V.up(base, 0.08), { radius: 3.9, life: 0.9 });
        shake(dim, center, 10, 0.25, 0.3);
        if (alive(victim)) {
            strike(player, victim, 5 * power, { knock: { dir: V.sub(base, player.location), horizontal: 0.4, vertical: 0.7 } });
        }
        for (const e of enemiesNear(player, base, 3.2, 3)) {
            if (e.id === victim.id)
                continue;
            strike(player, e, 4 * power, { knock: { dir: V.sub(e.location, base), horizontal: 0.9, vertical: 0.3 } });
        }
        yield 8;
    }
    finally {
        removeFx(sphere);
    }
}
export const aquaPrison = {
    id: "water.aqua_prison",
    slot: 4,
    name: "Aqua Prison",
    itemId: WATER_ITEMS.prison.item,
    cooldownCategory: WATER_ITEMS.prison.category,
    icon: WATER_ITEMS.prison.icon,
    summary: "Seal the creature you aim at inside a rotating sphere of water.",
    details: [
        "§7Traps the creature you look at (aim",
        "§7assist, 20 blocks) in a churning sphere for",
        "§73s: §f2 + 1.6§7/0.5s, weakened. The vortex drags",
        "§7nearby foes in, then it bursts (§f5§7 + §f4§7 splash).",
        "§8Stage III: wider pull. Stage IV: 4s prison.",
    ],
    baseCooldown: 320,
    cast: (ctx) => {
        const lock = acquireTarget(ctx.player, RANGE, 0.94);
        if (!lock.entity)
            return "§7Aim at a creature to imprison it.";
        return prisonRoutine(ctx, lock);
    },
};
