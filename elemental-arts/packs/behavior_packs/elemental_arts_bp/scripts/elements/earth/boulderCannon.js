import { distToBody, enemiesNear, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { impactBurst, P, particle, shake, sound, S } from "../../core/fx.js";
import { moveFx, removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { blockedBetween, groundAt } from "../../core/terrain.js";
import { rand, V } from "../../core/vec.js";
import { EARTH_ITEMS, easeOutBack, stanceOf } from "./shared.js";
/** Model centre height above the entity origin (14 model units). */
const CENTER = 14 / 16;
const FORM_TICKS = 9;
const SPEED = 1.3;
const GRAVITY = 0.022;
const MAX_FLIGHT = 34;
function* boulderRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const st = stanceOf(player);
    const rip = groundAt(dim, V.add(st.feet, V.scale(st.forward, 1.8)), 1.5, 4);
    const boulder = spawnFx(dim, ENTITY.boulder, V.up(rip, -1.1), st.yaw);
    if (!boulder)
        return;
    try {
        // --- 1. Tear a boulder out of the ground --------------------------------
        sound(dim, S.boulderForm, rip);
        particle(dim, P.crack, V.up(rip, 0.04), { size: 1.4, life: 3 });
        particle(dim, P.dustRing, V.up(rip, 0.06), { radius: 2.0, life: 0.5 });
        particle(dim, P.debris, V.up(rip, 0.3), { scale: 1.1 });
        particle(dim, P.converge, V.up(rip, 1.0), { scale: 1.2, radius: 2.4 });
        for (let t = 1; t <= FORM_TICKS; t++) {
            if (!player.isValid || !boulder.isValid)
                return;
            const f = V.flat(player.getViewDirection());
            const anchor = V.add(player.location, V.scale(f, 1.8));
            const k = easeOutBack(t / FORM_TICKS);
            const y = rip.y - 1.1 + (player.location.y + 1.15 - CENTER - (rip.y - 1.1)) * k;
            moveFx(boulder, { x: anchor.x, y, z: anchor.z }, V.yawOf(f));
            if (t % 3 === 0)
                particle(dim, P.pebbles, V.up(groundAt(dim, anchor, 1.5, 3), 0.2), { scale: 0.6 });
            if (t === 5)
                particle(dim, P.convergeGlow, V.up(anchor, 1.1), { scale: 0.8, radius: 1.6 });
            yield 1;
        }
        if (!player.isValid)
            return;
        // --- 2. Launch along the player's aim -----------------------------------
        const dir = V.norm(player.getViewDirection());
        let center = V.up(boulder.location, CENTER);
        let vel = V.scale(dir, SPEED);
        setPhase(boulder, 1);
        sound(dim, S.boulderLaunch, center, 1, rand(0.95, 1.08));
        particle(dim, P.flash, center, { scale: 0.9 });
        particle(dim, P.dust, center, { scale: 0.7 });
        shake(dim, player.location, 6, 0.12, 0.2);
        let impact;
        let direct;
        for (let t = 0; t < MAX_FLIGHT && !impact; t++) {
            const step = V.len(vel);
            const ahead = V.add(center, V.scale(V.norm(vel), step + 0.75));
            const wall = blockedBetween(dim, center, ahead);
            const next = V.add(center, vel);
            let best;
            let bestD = 1.35;
            for (const e of enemiesNear(player, next, 3.2)) {
                const d = Math.min(distToBody(e, next), distToBody(e, center));
                if (d < bestD) {
                    bestD = d;
                    best = e;
                }
            }
            if (best) {
                direct = best;
                impact = next;
            }
            else if (wall) {
                impact = V.sub(wall, V.scale(V.norm(vel), 0.4));
            }
            else {
                center = next;
                vel = { x: vel.x, y: vel.y - GRAVITY, z: vel.z };
                moveFx(boulder, V.up(center, -CENTER), V.yawOf(vel));
                yield 1;
            }
        }
        impact = impact ?? center;
        // --- 3. Detonate ---------------------------------------------------------
        moveFx(boulder, V.up(impact, -CENTER));
        setPhase(boulder, 2);
        const floor = groundAt(dim, impact, 1, 4);
        const nearGround = impact.y - floor.y < 2.5;
        sound(dim, S.boulderImpact, impact, 1, rand(0.9, 1.05));
        particle(dim, P.flash, impact, { scale: 2.0 });
        particle(dim, P.debris, impact, { scale: 2.2 });
        particle(dim, P.pebbles, impact, { scale: 2.0 });
        particle(dim, P.dust, impact, { scale: 2.0 });
        particle(dim, P.ember, impact, { scale: 1.0 });
        if (nearGround) {
            particle(dim, P.shockwave, V.up(floor, 0.1), { radius: 4.6, life: 0.45 });
            particle(dim, P.dustRing, V.up(floor, 0.06), { radius: 4.0, life: 0.55 });
            particle(dim, P.crack, V.up(floor, 0.04), { size: 2.3, life: 3.5 });
        }
        shake(dim, impact, 14, 0.45, 0.4);
        if (direct) {
            strike(player, direct, 10 * power, {
                knock: { dir: vel, horizontal: 1.5, vertical: 0.45 },
                effects: [["slowness", 40, 0]],
            });
        }
        for (const e of enemiesNear(player, impact, 3.6, 3)) {
            if (e.id === direct?.id)
                continue;
            const d = V.dist(e.location, impact);
            strike(player, e, 6 * power * (1 - (d / 3.6) * 0.5), {
                knock: { dir: V.sub(e.location, impact), horizontal: 1.0, vertical: 0.38 },
            });
        }
        yield 3;
        removeFx(boulder);
        // --- 4. Stage IV+: the boulder splinters into three ricocheting shards ---
        if (stage >= 4) {
            yield 3;
            const base = V.flat(vel);
            for (const ang of [0, 120, 240]) {
                const p = groundAt(dim, V.add(impact, V.scale(V.rotY(base, ang + 60), 2.4)), 2, 5);
                impactBurst(dim, p, 0.7);
                for (const e of enemiesNear(player, p, 1.9, 2.5)) {
                    strike(player, e, 3 * power, { knock: { dir: V.sub(e.location, p), horizontal: 0.6, vertical: 0.3 } });
                }
            }
            sound(dim, S.ruptureCrack, impact, 0.8, 1.2);
        }
    }
    finally {
        removeFx(boulder);
    }
}
export const boulderCannon = {
    id: "earth.boulder_cannon",
    slot: 1,
    name: "Boulder Cannon",
    itemId: EARTH_ITEMS.boulder.item,
    cooldownCategory: EARTH_ITEMS.boulder.category,
    icon: EARTH_ITEMS.boulder.icon,
    summary: "Tear a boulder from the ground and fire it where you aim.",
    details: [
        "§7Rips a magma-veined boulder out of the",
        "§7earth, then launches it. Explodes on",
        "§7impact: §f10§7 direct, §f6§7 splash, knockback.",
        "§8Stage IV: splinters into three shards.",
    ],
    baseCooldown: 120,
    cast: (ctx) => boulderRoutine(ctx),
};
