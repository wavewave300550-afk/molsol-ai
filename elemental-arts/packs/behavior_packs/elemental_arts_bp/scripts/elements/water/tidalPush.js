import { enemiesNear, knock, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { P, particle, shake, sound, S, splashBurst } from "../../core/fx.js";
import { moveFx, removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { douse } from "../../core/targeting.js";
import { blockedBetween, groundAt, groundY } from "../../core/terrain.js";
import { rand, V } from "../../core/vec.js";
import { stanceOf } from "../../core/stance.js";
import { rightOf, WATER_ITEMS } from "./shared.js";
const SPEED = 0.55;
const TRAVEL = 24;
const CRASH_LINGER = 12;
/** Half-width of the wave front in blocks (the model is 4 blocks wide). */
const HALF_WIDTH = 2.4;
function* tideRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const st = stanceOf(player);
    const fwd = st.forward;
    const right = rightOf(fwd);
    const waves = [];
    const launch = (t) => {
        const start = groundAt(dim, V.add(st.feet, V.scale(fwd, 1.0)), 2, 5);
        const e = spawnFx(dim, ENTITY.tidalWave, start, st.yaw);
        if (!e)
            return;
        waves.push({ e, pos: start, born: t, hit: new Set() });
        sound(dim, S.waveRise, start, 1, t === 0 ? 1 : 0.85);
        splashBurst(dim, start, 0.9);
        particle(dim, P.ripple, V.up(start, 0.06), { radius: 2.8, life: 0.8 });
    };
    const crash = (w, t) => {
        w.crashedAt = t;
        setPhase(w.e, 1);
        const front = groundAt(dim, V.add(w.pos, V.scale(fwd, 1.4)), 2, 5);
        sound(dim, S.waveCrash, front, 1, rand(0.9, 1.05));
        splashBurst(dim, V.up(front, 0.6), 1.8, front);
        particle(dim, P.ripple, V.up(front, 0.08), { radius: 3.6, life: 0.9 });
        particle(dim, P.mist, V.up(front, 1), { scale: 1.6 });
        shake(dim, front, 12, 0.3, 0.35);
        for (const e of enemiesNear(player, front, 3.3, 3)) {
            strike(player, e, 4 * power, { knock: { dir: fwd, horizontal: 1.0, vertical: 0.4 } });
            douse(e);
        }
    };
    try {
        launch(0);
        const secondAt = stage >= 4 ? 10 : -1;
        const last = Math.max(0, secondAt) + TRAVEL + CRASH_LINGER + 2;
        for (let t = 1; t <= last; t++) {
            if (t === secondAt)
                launch(t);
            for (const w of waves) {
                if (w.crashedAt !== undefined) {
                    if (t - w.crashedAt === CRASH_LINGER)
                        removeFx(w.e);
                    continue;
                }
                const age = t - w.born;
                if (age <= 0)
                    continue;
                if (age > TRAVEL) {
                    crash(w, t);
                    continue;
                }
                const ahead = V.add(w.pos, V.scale(fwd, SPEED));
                const gy = groundY(dim, ahead, 2.5, 5);
                const next = { x: ahead.x, y: gy ?? w.pos.y, z: ahead.z };
                if (blockedBetween(dim, V.up(w.pos, 1.1), V.up(V.add(next, V.scale(fwd, 0.9)), 1.1))) {
                    crash(w, t);
                    continue;
                }
                w.pos = next;
                moveFx(w.e, w.pos, st.yaw);
                // Sweep: everything in front of the wave is hit once, then carried along.
                for (const e of enemiesNear(player, w.pos, HALF_WIDTH + 2, 3)) {
                    const rel = V.sub(e.location, w.pos);
                    const along = rel.x * fwd.x + rel.z * fwd.z;
                    const lat = rel.x * right.x + rel.z * right.z;
                    if (along < -1.2 || along > 2.6 || Math.abs(lat) > HALF_WIDTH + 0.3)
                        continue;
                    if (!w.hit.has(e.id)) {
                        w.hit.add(e.id);
                        strike(player, e, 6 * power, { effects: [["slowness", 40, 0]] });
                        douse(e);
                    }
                    if (age % 2 === 0)
                        knock(e, { dir: fwd, horizontal: 0.78, vertical: 0.2 });
                }
                if (age % 3 === 0) {
                    const front = V.add(w.pos, V.scale(fwd, 1.2));
                    particle(dim, P.foam, V.up(front, 0.3), { scale: 1.0 });
                    particle(dim, P.splash, V.up(front, 1.2), { scale: 0.7 });
                }
                if (age === 9)
                    sound(dim, S.waveSurge, w.pos, 0.9);
            }
            yield 1;
        }
    }
    finally {
        for (const w of waves)
            removeFx(w.e);
    }
}
export const tidalPush = {
    id: "water.tidal_push",
    slot: 2,
    name: "Tidal Push",
    itemId: WATER_ITEMS.tide.item,
    cooldownCategory: WATER_ITEMS.tide.category,
    icon: WATER_ITEMS.tide.icon,
    summary: "Summon a curling wave that sweeps enemies away and crashes down.",
    details: [
        "§7A breaking wave rises before you and",
        "§7rolls forward 13 blocks, hitting (§f6§7) and",
        "§7carrying every enemy in its path, then",
        "§7crashes (§f4§7 splash). Walls break it early.",
        "§8Stage IV: a second wave follows.",
    ],
    baseCooldown: 200,
    cast: (ctx) => tideRoutine(ctx),
};
