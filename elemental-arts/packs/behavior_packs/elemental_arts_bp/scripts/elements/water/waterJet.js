import { EntityComponentTypes } from "@minecraft/server";
import { bodyCenter, enemiesNear, strike } from "../../core/combat.js";
import { ENTITY, PROP } from "../../core/constants.js";
import { P, particle, shake, sound, S, splashBurst } from "../../core/fx.js";
import { moveFx, removeFx, setFloatProp, setPhase, spawnFx } from "../../core/fxEntities.js";
import { douse } from "../../core/targeting.js";
import { blockedBetween, groundY } from "../../core/terrain.js";
import { clamp, rand, V } from "../../core/vec.js";
import { rightOf, WATER_ITEMS } from "./shared.js";
const RANGE = 16;
/** How fast the stream shoots out (blocks per tick) before it reaches full length. */
const EXTEND = 4.5;
/** The stream leaves just below and right of the caster's eyes, along their aim. */
function poseOf(player) {
    const dir = V.norm(player.getViewDirection());
    const flat = V.flat(dir);
    const head = player.getHeadLocation();
    const origin = V.add(V.add(V.up(head, -0.38), V.scale(dir, 0.55)), V.scale(rightOf(flat), 0.22));
    const pitch = clamp((-Math.asin(clamp(dir.y, -1, 1)) * 180) / Math.PI, -90, 90);
    return { origin, dir, yaw: V.yawOf(flat), pitch };
}
function alive(p) {
    const h = p.getComponent(EntityComponentTypes.Health);
    return !!h && h.currentValue > 0;
}
function* jetRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const channel = stage >= 4 ? 36 : 28;
    const first = poseOf(player);
    const jet = spawnFx(dim, ENTITY.waterJet, first.origin, first.yaw);
    if (!jet)
        return;
    const nextHit = new Map();
    let end = first.origin;
    let dir = first.dir;
    try {
        sound(dim, S.jetStart, first.origin);
        particle(dim, P.splash, first.origin, { scale: 0.5 });
        particle(dim, P.mist, first.origin, { scale: 0.5 });
        douse(player);
        try {
            player.addEffect("slowness", channel + 4, { amplifier: 1, showParticles: false });
        }
        catch {
            /* effect blocked */
        }
        for (let t = 0; t < channel; t++) {
            if (!player.isValid || !alive(player))
                break;
            const p = poseOf(player);
            dir = p.dir;
            const wall = blockedBetween(dim, p.origin, V.add(p.origin, V.scale(p.dir, RANGE)));
            const reach = wall ? V.dist(p.origin, wall) : RANGE;
            const len = Math.min(reach, (t + 1) * EXTEND);
            end = V.add(p.origin, V.scale(p.dir, len));
            moveFx(jet, p.origin, p.yaw);
            setFloatProp(jet, PROP.pitch, p.pitch);
            setFloatProp(jet, PROP.length, Math.max(0.1, len));
            // Everything along the stream is battered and pushed back.
            for (const e of enemiesNear(player, V.lerp(p.origin, end, 0.5), len / 2 + 2.5)) {
                const c = bodyCenter(e);
                const rel = V.sub(c, p.origin);
                const along = rel.x * p.dir.x + rel.y * p.dir.y + rel.z * p.dir.z;
                if (along < 0 || along > len + 0.7)
                    continue;
                if (V.dist(c, V.add(p.origin, V.scale(p.dir, along))) > 1.15)
                    continue;
                if ((nextHit.get(e.id) ?? -1) > t)
                    continue;
                nextHit.set(e.id, t + 3);
                strike(player, e, 1.5 * power, { knock: { dir: p.dir, horizontal: 0.5, vertical: 0.06 }, spark: false });
                douse(e);
                particle(dim, P.splash, c, { scale: 0.6 });
            }
            const hitting = len < RANGE - 0.01 && len >= reach - 0.01;
            if (t % 2 === 0) {
                particle(dim, P.splash, end, { scale: hitting ? 0.9 : 0.4 });
                particle(dim, P.foam, end, { scale: hitting ? 0.7 : 0.3 });
            }
            if (t % 3 === 0) {
                particle(dim, P.mist, end, { scale: 0.5 });
                const gy = groundY(dim, end, 0.5, 2.5);
                if (gy !== undefined)
                    particle(dim, P.ripple, { x: end.x, y: gy + 0.06, z: end.z }, { radius: 1.3, life: 0.6 });
            }
            if (t % 4 === 1)
                particle(dim, P.splash, V.add(p.origin, V.scale(p.dir, rand(1, Math.max(1.2, len)))), { scale: 0.25 });
            if (t % 12 === 0)
                sound(dim, S.jetLoop, p.origin, 0.9, rand(0.95, 1.05));
            if (t % 6 === 3 && hitting)
                sound(dim, S.jetImpact, end, 0.8, rand(0.9, 1.1));
            yield 1;
        }
        // Stage IV: the stream ends in a pressure burst.
        if (stage >= 4 && player.isValid) {
            splashBurst(dim, end, 1.5);
            sound(dim, S.waveCrash, end, 0.7, 1.3);
            shake(dim, end, 10, 0.25, 0.25);
            for (const e of enemiesNear(player, end, 2.4, 2.5)) {
                strike(player, e, 5 * power, { knock: { dir, horizontal: 1.2, vertical: 0.35 } });
            }
        }
        setPhase(jet, 1);
        yield 7;
    }
    finally {
        removeFx(jet);
    }
}
export const waterJet = {
    id: "water.water_jet",
    slot: 1,
    name: "Water Jet",
    itemId: WATER_ITEMS.jet.item,
    cooldownCategory: WATER_ITEMS.jet.category,
    icon: WATER_ITEMS.jet.icon,
    summary: "Channel a high-pressure stream that batters and drives enemies back.",
    details: [
        "§7Fires a spiralling high-pressure stream",
        "§7for 1.4s that follows your aim (16 blocks).",
        "§7Rapid hits (§f1.5§7 each) push foes back",
        "§7and put out fires.",
        "§8Stage IV: longer, ends in a pressure burst.",
    ],
    baseCooldown: 140,
    cast: (ctx) => jetRoutine(ctx),
};
