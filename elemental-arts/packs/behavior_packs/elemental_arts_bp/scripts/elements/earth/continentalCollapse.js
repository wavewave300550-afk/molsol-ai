import { enemiesNear, isMovable, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { flash, impactBurst, P, particle, shake, sound, S, title } from "../../core/fx.js";
import { moveFx, removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { groundAt, groundY } from "../../core/terrain.js";
import { rand, V } from "../../core/vec.js";
import { EARTH_ITEMS, easeInQuad, stanceOf } from "./shared.js";
const FAULTS = 6;
function* collapseRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const st = stanceOf(player);
    const center = groundAt(dim, st.feet, 1.5, 4);
    const radius = stage >= 5 ? 18 : 15;
    const meteorCount = stage >= 5 ? 8 : 5;
    const faultDirs = Array.from({ length: FAULTS }, (_, k) => V.rotY(st.forward, k * (360 / FAULTS)));
    const fissures = [];
    const plates = [];
    const meteors = [];
    const spires = [];
    const lifted = new Set();
    const suspended = [];
    const plateRing = (ringRadius, offsetDeg, scale) => {
        sound(dim, S.ultUplift, center, 1, ringRadius > 8 ? 0.9 : 1.0);
        for (let k = 0; k < FAULTS; k++) {
            const dir = V.rotY(st.forward, k * (360 / FAULTS) + offsetDeg);
            const at = groundAt(dim, V.add(center, V.scale(dir, ringRadius)), 4, 8);
            const e = spawnFx(dim, ENTITY.plate, V.up(at, -0.05), V.yawOf(dir));
            if (e)
                plates.push({ e, at });
            particle(dim, P.dustColumn, V.up(at, 0.3), { scale: 1.6 * scale });
            particle(dim, P.debris, V.up(at, 0.8), { scale: 1.6 * scale });
            particle(dim, P.crack, V.up(at, 0.04), { size: 2.2 * scale, life: 4 });
            particle(dim, P.ember, V.up(at, 0.3), { scale: 1.2 });
            for (const v of enemiesNear(player, at, 3.4, 4)) {
                strike(player, v, 6 * power, { knock: { dir, horizontal: 0.35, vertical: 1.05 }, charge: false });
                lifted.add(v.id);
            }
        }
        shake(dim, center, radius + 14, 0.55, 0.5);
    };
    try {
        for (let T = 0; T <= 120; T++) {
            if (!player.isValid)
                return;
            // ---- Invocation --------------------------------------------------------
            if (T === 0) {
                try {
                    player.addEffect("resistance", 130, { amplifier: 3, showParticles: false });
                }
                catch {
                    /* blocked */
                }
                title(player, "§6§lCONTINENTAL COLLAPSE", "§7The earth answers.", 40);
                sound(dim, S.ultCharge, center);
                particle(dim, P.sigil, V.up(center, 0.08), { radius: 7.5, life: 5.6, spin: 32 });
                particle(dim, P.sigil, V.up(center, 0.12), { radius: 3.6, life: 5.6, spin: -70 });
                shake(dim, center, radius + 12, 0.12, 1.2);
            }
            if (T < 20 && T % 5 === 0) {
                particle(dim, P.converge, V.up(st.feet, 1.2), { scale: 1.6, radius: 3.8 });
                particle(dim, P.convergeGlow, V.up(st.feet, 1.2), { scale: 1.4, radius: 3.0 });
                const p = V.add(center, V.scale(V.rotY(st.forward, rand(0, 360)), rand(1.5, 5)));
                particle(dim, P.ember, V.up(p, 0.1), { scale: 0.8 });
            }
            // ---- Faults --------------------------------------------------------------
            if (T === 20) {
                sound(dim, S.ultFault, center);
                shake(dim, center, radius + 12, 0.3, 1.6);
                for (const dir of faultDirs) {
                    const f = spawnFx(dim, ENTITY.fissure, V.up(groundAt(dim, V.add(center, V.scale(dir, 1.2)), 2, 5), 0.02), V.yawOf(dir));
                    if (f)
                        fissures.push(f);
                }
            }
            if (T >= 20 && T < 36) {
                const d = 1.5 + (T - 20);
                for (const dir of faultDirs) {
                    const p = V.add(center, V.scale(dir, d));
                    const gy = groundY(dim, p, 3, 6);
                    if (gy === undefined)
                        continue;
                    const at = { x: p.x, y: gy, z: p.z };
                    if (T % 2 === 0)
                        particle(dim, P.ember, V.up(at, 0.1), { scale: 0.7 });
                    if (T % 4 === 0)
                        particle(dim, P.dust, V.up(at, 0.3), { scale: 0.6 });
                }
            }
            // ---- Uplift ---------------------------------------------------------------
            if (T === 26)
                plateRing(6.5, 180 / FAULTS, 1.0);
            if (T === 32)
                plateRing(Math.min(12, radius - 3), 0, 1.15);
            // ---- Suspension -----------------------------------------------------------
            if (T === 38) {
                for (const p of plates)
                    setPhase(p.e, 1);
                for (const v of enemiesNear(player, center, radius, 10)) {
                    if (!isMovable(v))
                        continue;
                    lifted.add(v.id);
                    suspended.push(v);
                    try {
                        v.addEffect("levitation", 34, { amplifier: 2, showParticles: false });
                    }
                    catch {
                        /* immune */
                    }
                }
            }
            if (T > 38 && T < 70 && T % 4 === 0 && plates.length) {
                const p = plates[Math.floor(Math.random() * plates.length)].at;
                particle(dim, P.rubbleRain, V.up(p, 4), { scale: 0.8, radius: 1.6 });
                particle(dim, P.ember, V.up(p, 0.6), { scale: 0.8 });
                if (T % 12 === 0)
                    shake(dim, center, radius + 10, 0.15, 0.4);
            }
            // ---- Meteors ----------------------------------------------------------------
            if (T === 44) {
                const foes = enemiesNear(player, center, radius, 12)
                    .sort((a, b) => V.dist(a.location, center) - V.dist(b.location, center))
                    .slice(0, meteorCount);
                const targets = foes.map((e) => e.location);
                while (targets.length < meteorCount) {
                    targets.push(V.add(center, V.scale(V.rotY(st.forward, rand(0, 360)), rand(4, radius * 0.8))));
                }
                for (const tgt of targets) {
                    const to = groundAt(dim, tgt, 6, 14);
                    const out = V.flat(V.sub(to, center));
                    const from = V.add(V.up(to, rand(15, 19)), V.scale(out, -rand(4, 7)));
                    const e = spawnFx(dim, ENTITY.meteor, from, V.yawOf(V.sub(to, from)));
                    if (e)
                        meteors.push({ entity: e, from, to });
                    particle(dim, P.flash, V.up(from, 1.4), { scale: 2.4 });
                }
            }
            if (T === 56)
                sound(dim, S.meteorFall, center, 1);
            if (T === 58)
                particle(dim, P.sigil, V.up(center, 0.16), { radius: 10.5, life: 1.4, spin: 140 });
            if (T >= 56 && T < 70) {
                const u = easeInQuad((T - 56 + 1) / 14);
                for (const m of meteors)
                    moveFx(m.entity, V.lerp(m.from, V.up(m.to, -0.4), u), V.yawOf(V.sub(m.to, m.from)));
            }
            // ---- COLLAPSE -------------------------------------------------------------
            if (T === 70) {
                for (const p of plates) {
                    setPhase(p.e, 2);
                    particle(dim, P.debris, V.up(p.at, 1), { scale: 1.6 });
                    particle(dim, P.dust, V.up(p.at, 0.6), { scale: 1.8 });
                }
                meteors.forEach((m, i) => {
                    setPhase(m.entity, 2);
                    impactBurst(dim, m.to, 2.0);
                    particle(dim, P.magmaDebris, V.up(m.to, 0.5), { scale: 1.8 });
                    particle(dim, P.shockwave, V.up(m.to, 0.12), { radius: 5, life: 0.5 });
                    if (i < 3)
                        sound(dim, S.meteorImpact, m.to, 1, rand(0.85, 1.05));
                    for (const v of enemiesNear(player, m.to, 3.6, 4)) {
                        strike(player, v, 8 * power, { knock: { dir: V.sub(v.location, m.to), horizontal: 0.8, vertical: 0.2 }, charge: false });
                    }
                });
                sound(dim, S.ultCollapse, center);
                particle(dim, P.flash, V.up(center, 1), { scale: 6 });
                particle(dim, P.shockwave, V.up(center, 0.14), { radius: radius + 3, life: 0.75 });
                particle(dim, P.dustRing, V.up(center, 0.1), { radius: radius, life: 1.1 });
                particle(dim, P.debris, V.up(center, 0.5), { scale: 3 });
                particle(dim, P.dust, V.up(center, 0.5), { scale: 3 });
                shake(dim, center, radius + 24, 1.1, 1.6);
                flash(player, 1.0, 0.72, 0.38, 0.06, 0.7);
                // Everything that was lifted comes down, even if it stopped being a
                // valid target meanwhile (e.g. a player who switched to Creative).
                for (const v of suspended) {
                    try {
                        if (v.isValid)
                            v.removeEffect("levitation");
                    }
                    catch {
                        /* none */
                    }
                }
                for (const v of enemiesNear(player, center, radius, 14)) {
                    const d = V.distXZ(v.location, center);
                    strike(player, v, 14 * power * (1 - (0.4 * d) / radius), {
                        knock: { dir: V.sub(v.location, center), horizontal: 0.25, vertical: lifted.has(v.id) ? -2.2 : 0.25 },
                        effects: [
                            ["slowness", 100, 2],
                            ["weakness", 100, 1],
                        ],
                        charge: false,
                    });
                }
            }
            if (T === 74) {
                particle(dim, P.shockwave, V.up(center, 0.18), { radius: 10, life: 0.6 });
                particle(dim, P.dustRing, V.up(center, 0.1), { radius: 8, life: 0.9 });
            }
            if (T === 76)
                for (const m of meteors)
                    removeFx(m.entity);
            if (T === 86)
                for (const p of plates)
                    removeFx(p.e);
            // ---- Aftershocks ------------------------------------------------------------
            if (T === 80)
                sound(dim, S.ultAftershock, center);
            if (T === 80 || T === 90 || T === 100) {
                const foes = enemiesNear(player, center, radius, 8);
                const points = foes.slice(0, 3).map((e) => e.location);
                while (points.length < 3)
                    points.push(V.add(center, V.scale(V.rotY(st.forward, rand(0, 360)), rand(3, radius * 0.7))));
                for (const p of points) {
                    const at = groundAt(dim, p, 3, 6);
                    const e = spawnFx(dim, ENTITY.spike, V.up(at, -0.02), rand(0, 360));
                    if (e)
                        spires.push({ e, born: T });
                    impactBurst(dim, at, 0.9, false);
                    sound(dim, S.ruptureSpike, at, 0.8, rand(0.85, 1.0));
                    for (const v of enemiesNear(player, at, 2.0, 3)) {
                        strike(player, v, 4 * power, { knock: { dir: V.sub(v.location, at), horizontal: 0.3, vertical: 0.7 }, charge: false });
                    }
                }
                shake(dim, center, radius + 8, 0.25, 0.35);
            }
            if (T > 80 && T < 112 && T % 6 === 0) {
                const p = V.add(center, V.scale(V.rotY(st.forward, rand(0, 360)), rand(2, radius * 0.8)));
                particle(dim, P.rubbleRain, V.up(groundAt(dim, p, 4, 8), 6), { scale: 0.7, radius: 2 });
            }
            for (const s of spires) {
                if (T - s.born === 16)
                    setPhase(s.e, 1);
                if (T - s.born === 28)
                    removeFx(s.e);
            }
            if (T === 92)
                for (const f of fissures)
                    setPhase(f, 1);
            yield 1;
        }
    }
    finally {
        for (const f of fissures)
            removeFx(f);
        for (const p of plates)
            removeFx(p.e);
        for (const m of meteors)
            removeFx(m.entity);
        for (const s of spires)
            removeFx(s.e);
    }
}
export const continentalCollapse = {
    id: "earth.continental_collapse",
    slot: 5,
    name: "Continental Collapse",
    itemId: EARTH_ITEMS.collapse.item,
    cooldownCategory: EARTH_ITEMS.collapse.category,
    icon: EARTH_ITEMS.collapse.icon,
    summary: "Split the land, raise the continent, and bring it all crashing down.",
    details: [
        "§6ULTIMATE §8· §7needs full ★ charge",
        "§7Six faults tear the land, two rings of",
        "§7tectonic plates erupt and lift every foe,",
        "§7molten meteors form overhead, and the",
        "§7whole continent collapses at once.",
        "§8Stage V: wider area and 8 meteors.",
    ],
    baseCooldown: 600,
    ultimate: true,
    cast: (ctx) => collapseRoutine(ctx),
};
