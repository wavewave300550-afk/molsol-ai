import { enemiesNear, knock, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { P, particle, shake, sound, S } from "../../core/fx.js";
import { removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { groundAt, groundY } from "../../core/terrain.js";
import { rand, V } from "../../core/vec.js";
import { EARTH_ITEMS, stanceOf } from "./shared.js";
const COUNT = 9;
const STEP = 1.45;
const START = 2.0;
/** Spires stand for 1.5 s, then sink back: no terrain is ever changed. */
const STAND = 30;
const SINK = 12;
/** Lays out the eruption: one line, plus two branches at Stage IV+. */
function plan(origin, forward, stage) {
    const out = [];
    for (let i = 0; i < COUNT; i++) {
        out.push({ at: V.add(origin, V.scale(forward, START + i * STEP)), tick: i * 2, size: 1 });
    }
    if (stage >= 4) {
        const fork = out[3].at;
        for (const side of [-28, 28]) {
            const dir = V.rotY(forward, side);
            for (let j = 1; j <= 4; j++)
                out.push({ at: V.add(fork, V.scale(dir, j * STEP)), tick: (3 + j) * 2, size: 0.85 });
        }
    }
    return out;
}
function* ruptureRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const st = stanceOf(player);
    const spires = [];
    const fissures = [];
    const hit = new Set();
    try {
        // Stomp.
        const feet = groundAt(dim, st.feet, 1, 3);
        sound(dim, S.ruptureCrack, feet, 1, rand(0.95, 1.05));
        sound(dim, S.ruptureRumble, feet, 0.9);
        particle(dim, P.dustRing, V.up(feet, 0.06), { radius: 2.2, life: 0.5 });
        particle(dim, P.crack, V.up(feet, 0.04), { size: 1.4, life: 3 });
        particle(dim, P.pebbles, V.up(feet, 0.2), { scale: 0.8 });
        shake(dim, feet, 8, 0.25, 0.35);
        // Glowing fault line(s) racing ahead of the spires.
        const fis = spawnFx(dim, ENTITY.fissure, V.up(groundAt(dim, V.add(st.feet, V.scale(st.forward, 0.8)), 1.5, 4), 0.02), st.yaw);
        if (fis)
            fissures.push(fis);
        const steps = plan(st.feet, st.forward, stage);
        if (stage >= 4) {
            const fork = steps[3].at;
            for (const side of [-28, 28]) {
                const f = spawnFx(dim, ENTITY.fissure, V.up(groundAt(dim, fork, 2, 5), 0.02), V.yawOf(V.rotY(st.forward, side)));
                if (f)
                    fissures.push(f);
            }
        }
        const last = Math.max(...steps.map((s) => s.tick)) + STAND + SINK + 2;
        for (let t = 0; t <= last; t++) {
            // Erupt every spire scheduled for this tick.
            for (const s of steps) {
                if (s.tick !== t)
                    continue;
                const gy = groundY(dim, s.at, 3, 6);
                if (gy === undefined)
                    continue; // gaps and cliffs simply skip a spire
                const at = { x: s.at.x, y: gy, z: s.at.z };
                const e = spawnFx(dim, ENTITY.spike, V.up(at, -0.02), rand(0, 360));
                if (e)
                    spires.push({ entity: e, at, born: t });
                particle(dim, P.crack, V.up(at, 0.04), { size: 1.1 * s.size, life: 3 });
                particle(dim, P.dustColumn, V.up(at, 0.2), { scale: 0.9 * s.size });
                particle(dim, P.debris, V.up(at, 0.4), { scale: 1.0 * s.size });
                particle(dim, P.ember, V.up(at, 0.1), { scale: 0.6 });
                sound(dim, S.ruptureSpike, at, 0.85, rand(0.88, 1.12));
                if (t % 4 === 0)
                    shake(dim, at, 7, 0.18, 0.2);
                for (const v of enemiesNear(player, at, 1.9 * s.size + 0.3, 2.6)) {
                    if (hit.has(v.id))
                        continue;
                    hit.add(v.id);
                    strike(player, v, 7 * power, {
                        knock: { dir: st.forward, horizontal: 0.35, vertical: 0.92 },
                        effects: [["slowness", 60, 1]],
                    });
                }
            }
            // Standing spires act as jagged barriers that shove enemies aside.
            if (t % 5 === 0) {
                for (const sp of spires) {
                    if (t - sp.born > STAND || !sp.entity.isValid)
                        continue;
                    for (const v of enemiesNear(player, sp.at, 1.15, 2.5)) {
                        knock(v, { dir: V.sub(v.location, sp.at), horizontal: 0.55, vertical: 0.12 });
                    }
                }
            }
            // Sink spires back into the ground.
            for (const sp of spires) {
                const age = t - sp.born;
                if (age === STAND) {
                    setPhase(sp.entity, 1);
                    particle(dim, P.dust, V.up(sp.at, 0.3), { scale: 0.7 });
                    particle(dim, P.pebbles, V.up(sp.at, 0.8), { scale: 0.6 });
                }
                else if (age === STAND + SINK) {
                    removeFx(sp.entity);
                }
            }
            if (t === STAND + 10)
                for (const f of fissures)
                    setPhase(f, 1);
            yield 1;
        }
    }
    finally {
        for (const sp of spires)
            removeFx(sp.entity);
        for (const f of fissures)
            removeFx(f);
    }
}
export const tectonicRupture = {
    id: "earth.tectonic_rupture",
    slot: 2,
    name: "Tectonic Rupture",
    itemId: EARTH_ITEMS.rupture.item,
    cooldownCategory: EARTH_ITEMS.rupture.category,
    icon: EARTH_ITEMS.rupture.icon,
    summary: "A fault line tears forward, erupting jagged spires.",
    details: [
        "§7Stomp to split the ground: a glowing",
        "§7fissure races ahead and jagged spires",
        "§7burst up, hurling enemies (§f7§7) and",
        "§7briefly walling them off.",
        "§8Stage IV: the fault forks into three.",
    ],
    baseCooldown: 180,
    cast: (ctx) => ruptureRoutine(ctx),
};
