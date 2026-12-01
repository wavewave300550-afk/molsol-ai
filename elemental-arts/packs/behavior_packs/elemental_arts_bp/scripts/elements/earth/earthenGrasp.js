import { enemiesNear, isMovable, isPlayer, isTarget, NEVER_HIT, strike } from "../../core/combat.js";
import { ENTITY, FX_FAMILY } from "../../core/constants.js";
import { impactBurst, P, particle, shake, sound, S } from "../../core/fx.js";
import { removeFx, setPhase, spawnFx } from "../../core/fxEntities.js";
import { groundAt, groundY } from "../../core/terrain.js";
import { rand, sampleKeys, V } from "../../core/vec.js";
import { EARTH_ITEMS } from "./shared.js";
const RANGE = 22;
/** Client render scale of the hand (see the client entity). */
const SCALE = 1.5;
/** Palm-top height above the hand origin at rest, in blocks. */
const GRIP = (40 * SCALE) / 16;
/** Hand root height over time during the emerge animation (model units). */
const EMERGE_KEYS = [
    [0, -105],
    [0.38, 9],
    [0.52, -3],
    [0.64, 1],
    [0.75, 0],
];
/** Hand pitch over time during the slam animation (degrees, + = forward). */
const SLAM_KEYS = [
    [0, 0],
    [0.18, -20],
    [0.4, 92],
    [0.48, 84],
    [0.6, 87],
];
/** Looks for the creature under the crosshair, then within a narrow cone (aim assist). */
function acquire(player) {
    const head = player.getHeadLocation();
    const dir = V.norm(player.getViewDirection());
    try {
        const hits = player.getEntitiesFromViewDirection({ maxDistance: RANGE, excludeFamilies: [FX_FAMILY, "inanimate"], excludeTypes: NEVER_HIT });
        for (const h of hits)
            if (isTarget(player, h.entity))
                return { entity: h.entity, point: h.entity.location };
    }
    catch {
        /* ray failed */
    }
    let best;
    let bestScore = Infinity;
    for (const e of enemiesNear(player, player.location, RANGE)) {
        const to = V.sub(V.up(e.location, 0.9), head);
        const d = V.len(to);
        const cos = (to.x * dir.x + to.y * dir.y + to.z * dir.z) / Math.max(d, 1e-3);
        if (cos < 0.95)
            continue;
        const score = (1 - cos) * 40 + d * 0.05;
        if (score < bestScore) {
            bestScore = score;
            best = e;
        }
    }
    if (best)
        return { entity: best, point: best.location };
    try {
        const b = player.getBlockFromViewDirection({ maxDistance: RANGE });
        if (b) {
            const l = b.block.location;
            return { point: { x: l.x + b.faceLocation.x, y: l.y + b.faceLocation.y, z: l.z + b.faceLocation.z } };
        }
    }
    catch {
        /* ray failed */
    }
    return { point: V.add(head, V.scale(dir, 10)) };
}
function hold(victim, at) {
    if (!victim || !victim.isValid)
        return undefined;
    try {
        victim.teleport(at, { keepVelocity: false });
        if (!isPlayer(victim))
            victim.clearVelocity();
    }
    catch {
        return undefined;
    }
    return victim;
}
function* graspRoutine(ctx) {
    const { player, power, stage } = ctx;
    const dim = player.dimension;
    const lock = acquire(player);
    const base = groundAt(dim, lock.entity ? lock.entity.location : lock.point, 2, 12);
    const away = V.flat(V.sub(base, player.location));
    const yaw = V.yawOf(away);
    const hand = spawnFx(dim, ENTITY.hand, base, yaw);
    if (!hand)
        return;
    let victim = lock.entity && isMovable(lock.entity) ? lock.entity : undefined;
    const tank = lock.entity && !victim ? lock.entity : undefined;
    try {
        // --- Erupt beneath the target -------------------------------------------
        sound(dim, S.graspEmerge, base);
        particle(dim, P.crack, V.up(base, 0.04), { size: 2.6, life: 4 });
        particle(dim, P.dustRing, V.up(base, 0.06), { radius: 3.6, life: 0.7 });
        particle(dim, P.debris, V.up(base, 0.4), { scale: 1.6 });
        particle(dim, P.ember, V.up(base, 0.2), { scale: 1.2 });
        for (const a of [0, 120, 240])
            particle(dim, P.dustColumn, V.add(base, V.scale(V.rotY(away, a), 1.6)), { scale: 1.2 });
        shake(dim, base, 16, 0.35, 0.6);
        let caught = false;
        for (let t = 1; t <= 15; t++) {
            const rootY = sampleKeys(EMERGE_KEYS, t / 20);
            const gripY = base.y + (SCALE * (40 + rootY)) / 16 - 0.35;
            if (victim?.isValid) {
                if (!caught && gripY >= victim.location.y - 0.3)
                    caught = true;
                if (caught)
                    victim = hold(victim, { x: base.x, y: gripY, z: base.z });
            }
            if (t % 4 === 0)
                particle(dim, P.pebbles, V.up(base, 0.6), { scale: 0.8 });
            yield 1;
        }
        // --- Clench ---------------------------------------------------------------
        setPhase(hand, 1);
        const grip = V.up(base, GRIP - 0.4);
        sound(dim, S.graspClench, grip);
        particle(dim, P.debris, grip, { scale: 1.2 });
        particle(dim, P.flash, grip, { scale: 1.0 });
        shake(dim, base, 10, 0.3, 0.25);
        if (victim && victim.isValid && V.distXZ(victim.location, base) < 3.5) {
            victim = hold(victim, grip);
        }
        else {
            victim = undefined;
        }
        const held = victim ?? tank;
        if (held?.isValid) {
            strike(player, held, 4 * power, { effects: [["slowness", 60, 4], ["weakness", 80, 0]] });
        }
        const crushTicks = stage >= 4 ? 40 : 30;
        for (let t = 1; t <= crushTicks; t++) {
            victim = hold(victim, grip);
            if (t % 10 === 0) {
                const target = victim ?? tank;
                sound(dim, S.graspCrush, grip, 1, rand(0.9, 1.1));
                particle(dim, P.pebbles, grip, { scale: 0.9 });
                if (target?.isValid)
                    strike(player, target, 3 * power, { spark: true });
            }
            yield 1;
        }
        // --- Slam -------------------------------------------------------------------
        setPhase(hand, 2);
        const reach = GRIP - 0.1;
        for (let t = 1; t <= 12; t++) {
            const th = (sampleKeys(SLAM_KEYS, t / 20) * Math.PI) / 180;
            const p = V.add(base, { x: away.x * reach * Math.sin(th), y: reach * Math.cos(th), z: away.z * reach * Math.sin(th) });
            const floor = groundY(dim, p, 2, 4) ?? base.y;
            if (victim)
                victim = hold(victim, { x: p.x, y: Math.max(p.y - 0.5, floor + 0.05), z: p.z });
            if (t === 8) {
                const slam = groundAt(dim, V.add(base, V.scale(away, reach)), 2, 5);
                sound(dim, S.graspSlam, slam);
                impactBurst(dim, slam, 2.0);
                particle(dim, P.shockwave, V.up(slam, 0.1), { radius: 4.8, life: 0.5 });
                particle(dim, P.dust, V.up(slam, 0.5), { scale: 2.2 });
                shake(dim, slam, 18, 0.8, 0.6);
                const slammed = victim ?? tank;
                if (slammed?.isValid) {
                    strike(player, slammed, 9 * power, {
                        knock: { dir: away, horizontal: 0.6, vertical: 0.35 },
                        effects: [["slowness", 60, 1]],
                    });
                }
                for (const e of enemiesNear(player, slam, 3.3, 3)) {
                    if (e.id === slammed?.id)
                        continue;
                    strike(player, e, 5 * power, { knock: { dir: V.sub(e.location, slam), horizontal: 1.0, vertical: 0.4 } });
                }
                victim = undefined;
            }
            yield 1;
        }
        // --- Crumble back into the earth ----------------------------------------
        setPhase(hand, 3);
        particle(dim, P.dustRing, V.up(base, 0.06), { radius: 3.0, life: 0.8 });
        particle(dim, P.pebbles, V.up(base, 1.5), { scale: 1.2 });
        yield 20;
    }
    finally {
        removeFx(hand);
    }
}
export const earthenGrasp = {
    id: "earth.earthen_grasp",
    slot: 4,
    name: "Earthen Grasp",
    itemId: EARTH_ITEMS.grasp.item,
    cooldownCategory: EARTH_ITEMS.grasp.category,
    icon: EARTH_ITEMS.grasp.icon,
    summary: "A giant stone hand bursts up, seizes, crushes and slams a foe.",
    details: [
        "§7Targets the creature you look at (aim",
        "§7assist up to 22 blocks). The hand lifts",
        "§7it, crushes (§f4+3×3§7) and slams it down",
        "§7(§f9§7, plus §f5§7 splash around the impact).",
        "§8Stage IV: a longer, harder crush.",
    ],
    baseCooldown: 280,
    cast: (ctx) => graspRoutine(ctx),
};
