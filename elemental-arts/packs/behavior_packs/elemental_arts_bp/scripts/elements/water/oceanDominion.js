import { enemiesNear, knock, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { flash, P, particle, shake, sound, S, splashBurst, title } from "../../core/fx.js";
import { moveFx, removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { douse } from "../../core/targeting.js";
import { groundAt, groundY } from "../../core/terrain.js";
import { rand, V } from "../../core/vec.js";
import { stanceOf } from "../../core/stance.js";
import { WATER_ITEMS } from "./shared.js";
const WAVES = 4;
const MOVE_START = 46;
const COLLIDE = 68;
function* dominionRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const st = stanceOf(player);
    const center = groundAt(dim, st.feet, 1.5, 4);
    const radius = stage >= 5 ? 18 : 15;
    const start = radius + 2;
    let maelstrom;
    let geyser;
    const waves = [];
    const swirl = (reach, inward, around, up) => {
        for (const e of enemiesNear(player, center, reach, 12)) {
            const to = V.flat(V.sub(center, e.location));
            const tangent = { x: -to.z, y: 0, z: to.x };
            knock(e, { dir: V.add(V.scale(to, inward), V.scale(tangent, around)), horizontal: 0.42 + 0.1 * around, vertical: up });
        }
    };
    try {
        for (let T = 0; T <= 124; T++) {
            if (!player.isValid)
                return;
            // ---- Maelstrom -------------------------------------------------------------
            if (T === 0) {
                try {
                    player.addEffect("resistance", 130, { amplifier: 3, showParticles: false });
                }
                catch {
                    /* blocked */
                }
                title(player, "§b§lOCEAN DOMINION", "§7The tide obeys.", 40);
                sound(dim, S.ultMaelstrom, center);
                maelstrom = spawnFx(dim, ENTITY.maelstrom, V.up(center, 0.02), st.yaw);
                particle(dim, P.whirl, V.up(center, 0.1), { radius: 9.5, life: 6.2, spin: 150 });
                particle(dim, P.ripple, V.up(center, 0.08), { radius: 7, life: 1.0 });
                splashBurst(dim, V.up(center, 0.5), 1.4, center);
                shake(dim, center, radius + 12, 0.15, 1.6);
                douse(player);
            }
            if (T < COLLIDE) {
                if (T % 3 === 0)
                    swirl(radius + 2, 0.8, 0.9, 0.03);
                if (T % 10 === 5) {
                    for (const e of enemiesNear(player, center, radius + 2, 12))
                        strike(player, e, 1 * power, { spark: false, charge: false });
                }
                if (T % 8 === 0)
                    particle(dim, P.vortex, V.up(center, 0.2), { scale: 1.3, radius: 7 });
                if (T % 12 === 6)
                    particle(dim, P.mist, V.up(center, 0.8), { scale: 1.8 });
            }
            // ---- Great waves rise ---------------------------------------------------------
            if (T === 40) {
                sound(dim, S.ultWave, center);
                shake(dim, center, radius + 16, 0.35, 1.2);
                for (let k = 0; k < WAVES; k++) {
                    const out = V.rotY(st.forward, 45 + k * (360 / WAVES));
                    const inward = V.scale(out, -1);
                    const yaw = V.yawOf(inward);
                    const at = groundAt(dim, V.add(center, V.scale(out, start)), 4, 8);
                    const e = spawnFx(dim, ENTITY.greatWave, at, yaw);
                    if (e)
                        waves.push({ e, out, inward, yaw, hit: new Set() });
                    splashBurst(dim, V.up(at, 1), 2.2, at);
                    particle(dim, P.ripple, V.up(at, 0.08), { radius: 6, life: 1.0 });
                }
            }
            // ---- Great waves surge inward -------------------------------------------------
            if (T >= MOVE_START && T < COLLIDE) {
                const u = (T - MOVE_START + 1) / (COLLIDE - MOVE_START);
                const r = start + (3 - start) * u;
                for (const w of waves) {
                    const p = V.add(center, V.scale(w.out, r));
                    const pos = { x: p.x, y: groundY(dim, p, 4, 8) ?? center.y, z: p.z };
                    moveFx(w.e, pos, w.yaw);
                    const side = { x: -w.inward.z, y: 0, z: w.inward.x };
                    for (const e of enemiesNear(player, pos, 7, 6)) {
                        const rel = V.sub(e.location, pos);
                        const along = rel.x * w.inward.x + rel.z * w.inward.z;
                        const lat = rel.x * side.x + rel.z * side.z;
                        if (along < -1.5 || along > 4.5 || Math.abs(lat) > 5.4)
                            continue;
                        if (!w.hit.has(e.id)) {
                            w.hit.add(e.id);
                            strike(player, e, 7 * power, { charge: false });
                            douse(e);
                        }
                        if (T % 2 === 0)
                            knock(e, { dir: w.inward, horizontal: 0.85, vertical: 0.22 });
                    }
                    if (T % 3 === 0) {
                        const front = V.add(pos, V.scale(w.inward, 3));
                        particle(dim, P.foam, V.up(front, 0.4), { scale: 1.8 });
                        particle(dim, P.splash, V.up(front, 2), { scale: 1.2 });
                    }
                }
                if (T % 6 === 0)
                    shake(dim, center, radius + 10, 0.2, 0.4);
            }
            // ---- Collision: crash + geyser -----------------------------------------------
            if (T === COLLIDE) {
                for (const w of waves)
                    setPhase(w.e, 1);
                setPhase(maelstrom, 1);
                geyser = spawnFx(dim, ENTITY.geyser, V.up(center, 0.02), st.yaw);
                sound(dim, S.ultTideCrash, center);
                sound(dim, S.ultGeyser, center);
                splashBurst(dim, V.up(center, 1), 3.0, center);
                for (let k = 0; k < 8; k++) {
                    const p = groundAt(dim, V.add(center, V.scale(V.rotY(st.forward, k * 45), 3.4)), 3, 6);
                    particle(dim, P.crown, V.up(p, 1.1), { scale: 2.4 });
                }
                particle(dim, P.ripple, V.up(center, 0.1), { radius: 10, life: 1.0 });
                particle(dim, P.ripple, V.up(center, 0.12), { radius: 15, life: 1.4 });
                particle(dim, P.mist, V.up(center, 1.5), { scale: 3 });
                shake(dim, center, radius + 24, 1.0, 1.4);
                flash(player, 0.55, 0.82, 1.0, 0.05, 0.6);
                for (const e of enemiesNear(player, center, 9, 12)) {
                    const d = V.distXZ(e.location, center);
                    strike(player, e, 12 * power * (1 - (0.35 * d) / 9), {
                        knock: { dir: V.sub(e.location, center), horizontal: 0.3, vertical: 1.3 },
                        charge: false,
                    });
                    douse(e);
                }
            }
            // ---- Turbulence around the spout ------------------------------------------------
            if (T > COLLIDE && T < 96) {
                if (T % 4 === 0)
                    swirl(7, 0.15, 1.1, 0.32);
                if (T % 10 === 0) {
                    for (const e of enemiesNear(player, center, 7, 12))
                        strike(player, e, 1 * power, { spark: false, charge: false });
                }
                if (T % 7 === 0)
                    particle(dim, P.splash, V.up(center, 2 + rand(0, 4)), { scale: 1.4 });
            }
            if (T === 80)
                for (const w of waves)
                    removeFx(w.e);
            // ---- Collapse into rain --------------------------------------------------------
            if (T === 96) {
                setPhase(geyser, 1);
                sound(dim, S.ultRain, center);
                splashBurst(dim, V.up(center, 0.8), 2.2, center);
                for (const e of enemiesNear(player, center, radius, 12)) {
                    strike(player, e, 5 * power, {
                        effects: [
                            ["slowness", 100, 1],
                            ["weakness", 100, 0],
                        ],
                        charge: false,
                    });
                }
            }
            if (T >= 96 && T < 122 && T % 5 === 0) {
                const p = V.add(center, V.scale(V.rotY(st.forward, rand(0, 360)), rand(0, radius * 0.8)));
                particle(dim, P.rain, V.up(groundAt(dim, p, 4, 8), 8), { scale: 1, radius: 3.5 });
            }
            if (T === 100 && player.isValid) {
                try {
                    player.addEffect("regeneration", 100, { amplifier: stage >= 5 ? 2 : 1, showParticles: true });
                }
                catch {
                    /* blocked */
                }
                particle(dim, P.sparkle, V.up(player.location, 1), { scale: 1.6 });
                particle(dim, P.bubbles, V.up(player.location, 0.5), { scale: 1.4 });
            }
            if (T === 110) {
                removeFx(geyser);
                removeFx(maelstrom);
            }
            yield 1;
        }
    }
    finally {
        for (const w of waves)
            removeFx(w.e);
        removeFx(geyser);
        removeFx(maelstrom);
    }
}
export const oceanDominion = {
    id: "water.ocean_dominion",
    slot: 5,
    name: "Ocean Dominion",
    itemId: WATER_ITEMS.dominion.item,
    cooldownCategory: WATER_ITEMS.dominion.category,
    icon: WATER_ITEMS.dominion.icon,
    summary: "Open a maelstrom, call four colossal waves to collide, and erupt a geyser.",
    details: [
        "§6ULTIMATE §8· §7needs full ★ charge",
        "§7A maelstrom spirals every enemy inward,",
        "§7four colossal tidal waves rise and crash",
        "§7together, a geyser launches the survivors",
        "§7and the tide renews you. §8Stage V: wider.",
    ],
    baseCooldown: 600,
    ultimate: true,
    cast: (ctx) => dominionRoutine(ctx),
};
