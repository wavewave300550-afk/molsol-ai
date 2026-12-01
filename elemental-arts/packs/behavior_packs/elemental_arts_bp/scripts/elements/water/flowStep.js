import { system } from "@minecraft/server";
import { enemiesNear, knock, strike } from "../../core/combat.js";
import { ENTITY } from "../../core/constants.js";
import { P, particle, sound, S, splashBurst } from "../../core/fx.js";
import { removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { scheduler } from "../../core/scheduler.js";
import { douse } from "../../core/targeting.js";
import { groundAt } from "../../core/terrain.js";
import { V } from "../../core/vec.js";
import { rightOf, WATER_ITEMS } from "./shared.js";
/** Ticks of continuous current that carry the caster (~8 blocks). */
const DASH_TICKS = 6;
/** Window (ticks) in which Flow Step can be re-used for a chained dash. */
const CHAIN_WINDOW = 32;
const chains = new Map();
function* dashRoutine(ctx, first) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const dir = V.flat(player.getViewDirection());
    const yaw = V.yawOf(dir);
    const right = rightOf(dir);
    const start = groundAt(dim, player.location, 1, 3);
    const current = spawnFx(dim, ENTITY.riptide, V.up(start, 0.02), yaw);
    const parted = new Set();
    try {
        sound(dim, S.dash, player.location, 1, first ? 1 : 1.12);
        splashBurst(dim, V.up(player.location, 0.3), 0.8, start);
        douse(player);
        try {
            player.addEffect("resistance", 14, { amplifier: 2, showParticles: false });
            player.addEffect("slow_falling", 30, { amplifier: 0, showParticles: false });
        }
        catch {
            /* effect blocked */
        }
        for (let t = 0; t < DASH_TICKS; t++) {
            if (!player.isValid)
                return;
            // The current keeps carrying the caster for several ticks: smooth, not a jolt.
            knock(player, { dir, horizontal: t === 0 ? 1.25 : 0.95, vertical: t === 0 ? 0.28 : 0.04 });
            const at = player.location;
            particle(dim, P.splash, V.up(at, 0.4), { scale: 0.45 });
            particle(dim, P.foam, V.up(at, 0.2), { scale: 0.45 });
            particle(dim, P.bubbles, V.up(at, 0.8), { scale: 0.6 });
            if (t % 2 === 1)
                particle(dim, P.mist, V.up(at, 0.8), { scale: 0.5 });
            // Enemies in the way are parted by the current.
            for (const e of enemiesNear(player, at, 1.9, 2.5)) {
                if (parted.has(e.id))
                    continue;
                parted.add(e.id);
                const rel = V.sub(e.location, at);
                const side = rel.x * right.x + rel.z * right.z >= 0 ? right : V.scale(right, -1);
                strike(player, e, 2 * power, { knock: { dir: side, horizontal: 0.75, vertical: 0.25 } });
            }
            yield 1;
        }
        if (!player.isValid)
            return;
        // Arrival: the current breaks in a ring of spray.
        const land = groundAt(dim, player.location, 1.5, 4);
        sound(dim, S.dashLand, land);
        splashBurst(dim, V.up(land, 0.4), 1.3, land);
        particle(dim, P.ripple, V.up(land, 0.07), { radius: 2.9, life: 0.7 });
        const dmg = (stage >= 3 ? 4.5 : 3) * power;
        for (const e of enemiesNear(player, land, 2.8, 2.5)) {
            strike(player, e, dmg, { knock: { dir: V.sub(e.location, land), horizontal: 0.9, vertical: 0.35 } });
            douse(e);
        }
        if (first)
            chains.set(player.id, { until: system.currentTick + CHAIN_WINDOW, left: stage >= 4 ? 2 : 1 });
        yield 8;
        setPhase(current, 1);
        yield 15;
    }
    finally {
        removeFx(current);
    }
}
export const flowStep = {
    id: "water.flow_step",
    slot: 3,
    name: "Flow Step",
    itemId: WATER_ITEMS.flow.item,
    cooldownCategory: WATER_ITEMS.flow.category,
    icon: WATER_ITEMS.flow.icon,
    summary: "Ride a rushing current ~8 blocks; use again quickly to chain a second dash.",
    details: [
        "§7A twisting riptide carries you ~8 blocks",
        "§7where you look. Enemies in the way are",
        "§7swept aside (§f2§7); you land in a splash (§f3§7).",
        "§eUse again within 1.5s§7 to chain a dash.",
        "§8Stage III: harder landing. Stage IV: 2 chains.",
    ],
    baseCooldown: 160,
    cast: (ctx) => dashRoutine(ctx, true),
    recast: (ctx) => {
        const c = chains.get(ctx.player.id);
        if (!c)
            return false;
        if (c.until < system.currentTick || c.left <= 0) {
            chains.delete(ctx.player.id);
            return false;
        }
        c.left--;
        c.until = system.currentTick + CHAIN_WINDOW;
        scheduler.start("water.flow_step.chain", dashRoutine(ctx, false), ctx.player.id);
        return true;
    },
};
