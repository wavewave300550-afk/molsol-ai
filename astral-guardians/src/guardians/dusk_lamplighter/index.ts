import { Dimension, Entity, EntityHurtBeforeEvent, Player, Vector3, system } from "@minecraft/server";
import { IGNORED_FAMILIES } from "../../config.js";
import {
    AbilityDefinition,
    BasicAttackDefinition,
    GuardianDefinition,
    GuardianSession,
    dealDamage,
    framework,
    fx,
    isValidTarget,
    launchDrone,
    launchShot,
    ledger,
    removeProp,
    rewind,
    targetsInCone,
    targetsInRadius,
    tryEffect,
    vec,
} from "../../framework/index.js";
import { Pose, TIME } from "./poses.js";

/**
 * Guardian No.004 - DUSK LAMPLIGHTER
 *
 * It walks the streets at nightfall and leaves a light wherever it has been. Some of those lights
 * are not lamps.
 *
 *   1  Cinder Rain  - three seconds of rapid blows, then a finisher
 *   2  Slow Match   - prime a block or a creature with a touch; use again to light it from afar
 *   3  Cinder Moth  - a clockwork moth that flies to the warmest thing it can sense and bursts;
 *                     fire and lava are warmer than any creature
 *   4  Haze         - an all but invisible bubble that drifts where you look and bursts on contact
 *   U  LAST LIGHT   - hide the guardian inside another creature; when that creature is attacked,
 *                     the attacker is blown up and the fight is turned back thirty seconds
 */

/** Balance numbers. Damage in half-hearts, times in ticks (20 = 1 s), distances in blocks. */
export const TUNING = {
    basic: { damage: 4, reach: 4.5, interval: 8 },
    rain: { cooldown: 240, hits: 30, damage: 1, range: 4.8, finisher: 7, finisherKnockback: 1.4 },
    match: { cooldown: 160, reach: 5.5, lifetime: 1200, radius: 4, damage: 18, edgeDamage: 8, direct: 22, knockback: 1.3 },
    moth: { cooldown: 400, lifetime: 240, speed: 0.3, sense: 16, blockSense: 4, charges: 3, rearm: 20, radius: 3, damage: 10, edgeDamage: 5 },
    haze: { cooldown: 80, speed: 0.45, lifetime: 100, hitRadius: 0.8, radius: 2.5, damage: 12, edgeDamage: 6, max: 3 },
    lastLight: { cooldown: 2400, reach: 6, duration: 1200, span: 600, radius: 24, record: 32, delay: 16, damage: 30, splash: 14, blastRadius: 4 },
};

const MOTH = "astral:cinder_moth";
const BUBBLE = "astral:haze_bubble";

const SND = {
    summon: "astral.summon",
    desummon: "astral.desummon",
    switch: "astral.switch",
    deny: "astral.deny",
    tick: "astral.tick",
    swing: "astral.swing",
    hit: "astral.hit",
    name: "astral.lmp_name_voice",
    barrageVoice: "astral.lmp_barrage_voice",
    barrageEndVoice: "astral.lmp_barrage_end_voice",
    plant: "astral.lmp_plant",
    pinch: "astral.lmp_pinch",
    chargeBlast: "astral.lmp_charge_blast",
    mothVoice: "astral.lmp_moth_voice",
    mothRelease: "astral.lmp_moth_release",
    mothTick: "astral.lmp_moth_tick",
    mothBlast: "astral.lmp_moth_blast",
    bubbleFire: "astral.lmp_bubble_fire",
    bubbleBlast: "astral.lmp_bubble_blast",
    hide: "astral.lmp_hide",
    triggerVoice: "astral.lmp_trigger_voice",
    triggerBlast: "astral.lmp_trigger_blast",
    rewind: "astral.lmp_rewind",
} as const;

const FX = {
    hitSpark: "astral:lmp_hit_spark",
    hitFlash: "astral:lmp_hit_flash",
    impactSparks: "astral:lmp_impact_sparks",
    shockRing: "astral:lmp_shock_ring",
    ownerAura: "astral:lmp_owner_aura",
    blast: "astral:lmp_blast",
    smoke: "astral:lmp_smoke",
    mark: "astral:lmp_mark",
    haze: "astral:lmp_haze",
    mothTrail: "astral:lmp_moth_trail",
    rewind: "astral:lmp_rewind",
    rewindMark: "astral:lmp_rewind_mark",
} as const;

/** Blocks that are warmer than any living thing. */
const HOT_BLOCKS = new Set([
    "minecraft:fire", "minecraft:soul_fire", "minecraft:lava", "minecraft:flowing_lava", "minecraft:magma",
    "minecraft:campfire", "minecraft:soul_campfire", "minecraft:lit_furnace", "minecraft:lit_blast_furnace", "minecraft:lit_smoker",
]);

function chest(g: Entity): Vector3 {
    const l = g.location;
    return { x: l.x, y: l.y + 1.8, z: l.z };
}

function jitter(p: Vector3, r: number): Vector3 {
    return { x: p.x + vec.rand(-r, r), y: p.y + vec.rand(-r, r), z: p.z + vec.rand(-r, r) };
}

function viewDir(p: Player): Vector3 {
    try {
        return vec.normalize(p.getViewDirection());
    } catch {
        return { x: 0, y: 0, z: 1 };
    }
}

function hitFx(dim: Dimension, at: Vector3): void {
    fx.particle(dim, FX.hitSpark, at);
    fx.particle(dim, FX.hitFlash, at);
}

function isLiving(owner: Player, e: Entity): boolean {
    try {
        if (!e.isValid || e.id === owner.id) return false;
        const fam = e.getComponent("minecraft:type_family");
        if (fam && IGNORED_FAMILIES.some((f) => fam.hasTypeFamily(f))) return false;
        const h = e.getComponent("minecraft:health");
        return !!h && h.currentValue > 0;
    } catch {
        return false;
    }
}

/**
 * An explosion that harms creatures and nothing else: no block is broken, no item is thrown about,
 * and the usual rules about pets, villagers and other players apply. `direct` takes `directDamage`.
 */
function blast(owner: Player, dim: Dimension, at: Vector3, radius: number, damage: number, edge: number,
               sound: string, direct?: Entity, directDamage = damage): number {
    fx.particle(dim, FX.blast, at, fx.molang({ radius }));
    fx.particle(dim, FX.smoke, at);
    fx.sound(dim, sound, at, 1, 1);
    if (!owner.isValid) return 0;
    let n = 0;
    const victims = targetsInRadius(owner, at, radius, 24);
    if (direct && direct.isValid && isValidTarget(owner, direct, true) && !victims.some((v) => v.id === direct.id)) victims.push(direct);
    for (const t of victims) {
        const c = fx.bodyCenter(t);
        const d = vec.distance(c, at);
        const isDirect = !!direct && t.id === direct.id;
        const amount = isDirect ? directDamage : Math.round(damage - (damage - edge) * vec.clamp(d / radius, 0, 1));
        const away = vec.sub(c, at);
        const dir = vec.length(vec.horizontal(away)) > 0.05 ? away : { x: vec.rand(-1, 1), y: 0, z: vec.rand(-1, 1) };
        if (dealDamage(owner, t, amount, { pierce: true, knockback: { dir, h: TUNING.match.knockback, v: 0.5 } })) n++;
    }
    return n;
}

// --------------------------------------------------------------------------- follow-up attack

const basicAttack: BasicAttackDefinition = {
    minInterval: TUNING.basic.interval,
    onAttack({ session: s, player, guardian }, hint) {
        const T = TUNING.basic;
        const dim = guardian.dimension;
        const target = hint && isValidTarget(player, hint, true)
            ? hint
            : targetsInCone(player, player.getHeadLocation(), viewDir(player), T.reach, 0.82, 1, true)[0];
        const right = !s.data.get("basicLeft");
        s.data.set("basicLeft", right);

        const a = s.begin("basic", TIME.attackLength, true);
        s.setPose(right ? Pose.AttackR : Pose.AttackL);
        s.setAnchor(target
            ? { kind: "entity", target, distance: 2.0 }
            : { kind: "front", distance: 1.3, side: right ? 0.55 : -0.55, aim: true });
        fx.sound(dim, SND.swing, guardian.location, 0.8, vec.rand(0.95, 1.1));
        a.at(TIME.attackImpact, () => {
            if (!target || !target.isValid || !guardian.isValid || !player.isValid) return;
            if (vec.distance(target.location, guardian.location) > T.reach + 1.5) return;
            const dir = vec.sub(target.location, player.location);
            if (dealDamage(player, target, T.damage, { pierce: true, knockback: { dir, h: 0.3, v: 0.08 } })) {
                const at = fx.bodyCenter(target);
                hitFx(dim, at);
                fx.sound(dim, SND.hit, at, 0.9, vec.rand(0.95, 1.1));
            }
        });
        a.onEnd(() => s.resetStance());
    },
};

// --------------------------------------------------------------------------- 1 - Cinder Rain

const rain: AbilityDefinition = {
    id: "rain",
    name: "Cinder Rain",
    cooldown: TUNING.rain.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.rain;
        const dim = guardian.dimension;
        const finisherAt = T.hits * TIME.barrageBeat;
        const a = s.begin("rain", finisherAt + TIME.barrageEndLength);
        s.setPose(Pose.Barrage);
        s.setAnchor({ kind: "front", distance: 1.5, side: 0.5, up: 0.05, aim: true });
        fx.sound(dim, SND.barrageVoice, guardian.location, 1, 1);

        a.every(0, finisherAt - TIME.barrageBeat, TIME.barrageBeat, (i) => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const targets = targetsInCone(player, player.getHeadLocation(), dir, T.range, 0.78, 6);
            for (const t of targets) {
                dealDamage(player, t, T.damage, { pierce: true, pin: true });
                fx.particle(dim, FX.hitSpark, jitter(fx.bodyCenter(t), 0.35));
                if (i % 6 === 0) tryEffect(t, "slowness", 14, 3);
            }
            if (targets.length > 0) fx.sound(dim, SND.hit, fx.bodyCenter(targets[0]), 0.7, 0.95 + i * 0.012);
            else if (i % 2 === 0) fx.sound(dim, SND.swing, chest(guardian), 0.45, 1.15 + (i % 4) * 0.05);
        });
        a.at(finisherAt, () => {
            s.setPose(Pose.BarrageEnd);
            if (guardian.isValid) fx.sound(dim, SND.barrageEndVoice, guardian.location, 1, 1);
        });
        a.at(finisherAt + TIME.barrageEndImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const targets = targetsInCone(player, player.getHeadLocation(), dir, T.range + 0.6, 0.7, 8);
            for (const t of targets) {
                dealDamage(player, t, T.finisher, { pierce: true, knockback: { dir, h: T.finisherKnockback, v: 0.45 } });
                const at = fx.bodyCenter(t);
                fx.particle(dim, FX.impactSparks, at);
                fx.particle(dim, FX.shockRing, at);
            }
            const at = targets.length > 0 ? fx.bodyCenter(targets[0]) : vec.add(chest(guardian), vec.scale(dir, 2));
            fx.sound(dim, SND.hit, at, 1, 0.7);
            if (targets.length === 0) fx.particle(dim, FX.shockRing, at);
        });
        a.onEnd((reason) => {
            if (reason === "cancel" && guardian.isValid) fx.stopSoundNear(dim, guardian.location, 40, SND.barrageVoice);
            s.resetStance();
        });
        return true;
    },
};

// --------------------------------------------------------------------------- 2 - Slow Match

/** A primed charge: on a spot in the world, or riding on a creature. */
interface Charge {
    dimension: Dimension;
    point?: Vector3;
    entity?: Entity;
    expires: number;
}

function chargeOf(s: GuardianSession): Charge | undefined {
    return s.data.get("charge") as Charge | undefined;
}

function chargePoint(c: Charge): Vector3 | undefined {
    if (c.entity) return c.entity.isValid ? fx.bodyCenter(c.entity) : undefined;
    return c.point;
}

/** What the owner could prime right now: the creature or the block face within arm's reach of the guardian. */
function touchable(player: Player): { entity?: Entity; point?: Vector3 } | undefined {
    const T = TUNING.match;
    // Raycast distances are whole blocks to the engine (vec.rayReach): a reach of 5.5 would be read as 5.
    // Cast to the next whole block and hold the hit to the real reach.
    const cast = vec.rayReach(T.reach);
    try {
        for (const hit of player.getEntitiesFromViewDirection({ maxDistance: cast })) {
            if (hit.distance > T.reach) continue;
            if (isValidTarget(player, hit.entity, true)) return { entity: hit.entity };
        }
    } catch {
        /* fall through */
    }
    try {
        const hit = player.getBlockFromViewDirection({ maxDistance: cast, includeLiquidBlocks: false, includePassableBlocks: false });
        if (hit) {
            const point = vec.add(hit.block.location, hit.faceLocation);
            if (vec.distance(player.getHeadLocation(), point) <= T.reach + 0.3) return { point };
        }
    } catch {
        /* nothing */
    }
    return undefined;
}

const match: AbilityDefinition = {
    id: "match",
    name: "Slow Match",
    cooldown: TUNING.match.cooldown,
    canUse({ session, player }) {
        if (chargeOf(session)) return undefined;
        return touchable(player) ? undefined : "§eNothing within reach to prime";
    },
    activate({ session: s, player, guardian, held }) {
        const T = TUNING.match;
        const dim = guardian.dimension;
        const armed = chargeOf(s);

        if (!armed) {
            // first use: the touch. It costs no cooldown; the cooldown starts when the charge is lit.
            const what = touchable(player);
            if (!what) return false;
            const a = s.begin("plant", TIME.plantLength);
            s.setPose(Pose.Plant);
            s.setAnchor(what.entity
                ? { kind: "entity", target: what.entity, distance: 1.4 }
                : { kind: "front", distance: 1.2, side: 0.4, up: 0.05, aim: true });
            a.at(TIME.plantImpact, () => {
                if (what.entity && !what.entity.isValid) return;
                s.data.set("charge", { dimension: dim, point: what.point, entity: what.entity, expires: system.currentTick + T.lifetime } satisfies Charge);
                const at = what.entity ? fx.bodyCenter(what.entity) : (what.point as Vector3);
                fx.sound(dim, SND.plant, at, 0.9, 1);
                fx.particle(dim, FX.mark, at);
            });
            a.onEnd(() => s.resetStance());
            return false;
        }

        // second use: the pinch. Holding the button down from the first use must not set it off.
        if (held) return false;
        const a = s.begin("pinch", TIME.pinchLength);
        s.setPose(Pose.Pinch);
        s.setAnchor({ kind: "follow" });
        a.at(TIME.pinchImpact, () => {
            if (guardian.isValid) fx.sound(dim, SND.pinch, guardian.location, 1, 1);
            s.data.delete("charge");
            const at = chargePoint(armed);
            if (!at || armed.dimension.id !== dim.id) {
                s.notify("§7The charge was lost", system.currentTick, 40);
                return;
            }
            blast(player, armed.dimension, at, T.radius, T.damage, T.edgeDamage, SND.chargeBlast, armed.entity, T.direct);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 3 - Cinder Moth

interface Heat {
    at: Vector3;
    score: number;
    entity?: Entity;
}

function onFire(e: Entity): boolean {
    try {
        return e.hasComponent("minecraft:onfire");
    } catch {
        return false;
    }
}

/** The warmest thing the moth can sense from `pos`: creatures count for something, flames for more. */
function warmest(owner: Player, dim: Dimension, pos: Vector3): Heat | undefined {
    const T = TUNING.moth;
    let best: Heat | undefined;
    const consider = (h: Heat): void => {
        if (!best || h.score > best.score) best = h;
    };
    try {
        for (const e of dim.getEntities({ location: pos, maxDistance: T.sense })) {
            if (!isValidTarget(owner, e)) continue;
            const at = fx.bodyCenter(e);
            consider({ at, entity: e, score: (onFire(e) ? 2.5 : 1) / (1 + vec.distance(at, pos) / 8) });
        }
    } catch {
        /* nothing alive */
    }
    const bx = Math.floor(pos.x);
    const by = Math.floor(pos.y);
    const bz = Math.floor(pos.z);
    const r = T.blockSense;
    for (let dx = -r; dx <= r; dx++) {
        for (let dy = -2; dy <= 2; dy++) {
            for (let dz = -r; dz <= r; dz++) {
                try {
                    const b = dim.getBlock({ x: bx + dx, y: by + dy, z: bz + dz });
                    if (!b || !HOT_BLOCKS.has(b.typeId)) continue;
                    const at = { x: bx + dx + 0.5, y: by + dy + 0.5, z: bz + dz + 0.5 };
                    consider({ at, score: 3 / (1 + vec.distance(at, pos) / 8) });
                } catch {
                    /* unloaded */
                }
            }
        }
    }
    return best;
}

const moth: AbilityDefinition = {
    id: "moth",
    name: "Cinder Moth",
    cooldown: TUNING.moth.cooldown,
    canUse({ session }) {
        const m = session.data.get("moth") as Entity | undefined;
        return m && m.isValid ? "§eThe moth is still hunting" : undefined;
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.moth;
        const dim = guardian.dimension;
        const a = s.begin("release", TIME.releaseLength);
        s.setPose(Pose.Release);
        s.setAnchor({ kind: "front", distance: 1.2, side: 0.5, up: 0.05, aim: true });
        fx.sound(dim, SND.mothVoice, guardian.location, 1, 1);

        a.at(TIME.releaseImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const start = vec.add(player.getHeadLocation(), vec.scale(dir, 1.4));
            let charges = T.charges;
            let rearm = 0;
            let heat: Heat | undefined;
            let drift = vec.scale(vec.normalize(vec.horizontal(dir), { x: 0, y: 0, z: 1 }), 0.08);
            const drone = launchDrone(player, MOTH, start, {
                lifetime: T.lifetime,
                onTick: (e, age) => {
                    const pos = e.location;
                    if (age % 8 === 0) heat = warmest(player, dim, pos);
                    if (age % 10 === 0) fx.sound(dim, SND.mothTick, pos, 0.5, vec.rand(0.95, 1.1));
                    if (age % 4 === 0) fx.particle(dim, FX.mothTrail, pos);
                    if (!heat || (heat.entity && !heat.entity.isValid)) {
                        heat = undefined;
                        return vec.add(pos, drift); // nothing warm: it wanders on
                    }
                    const target = heat.entity ? fx.bodyCenter(heat.entity) : heat.at;
                    const to = vec.sub(target, pos);
                    const d = vec.length(to);
                    if (d <= 1.1) {
                        if (age < rearm) return undefined;
                        // warm enough: it bursts - on a creature, or uselessly in the flames that lured it
                        blast(player, dim, pos, T.radius, T.damage, T.edgeDamage, SND.mothBlast, heat.entity, T.damage);
                        charges--;
                        rearm = age + T.rearm;
                        return charges > 0 ? undefined : null;
                    }
                    const step = vec.scale(vec.normalize(to), Math.min(T.speed, d));
                    drift = vec.scale(vec.normalize(vec.horizontal(step), drift), 0.08);
                    try {
                        // whole blocks only for the engine (vec.rayReach): 0.8 would be read as 0
                        const look = T.speed + 0.5;
                        const wall = dim.getBlockFromRay(pos, vec.normalize(to), { maxDistance: vec.rayReach(look), includeLiquidBlocks: false, includePassableBlocks: false });
                        const near = !!wall && vec.distance(pos, vec.add(wall.block.location, wall.faceLocation)) <= look;
                        if (near && d > T.speed + 1.2) return { x: pos.x, y: pos.y + 0.25, z: pos.z }; // climb over what is in the way
                    } catch {
                        /* outside the world */
                    }
                    return vec.add(pos, step);
                },
                onExpire: (at) => fx.particle(dim, FX.smoke, at),
            });
            if (!drone) return;
            s.data.set("moth", drone);
            fx.sound(dim, SND.mothRelease, start, 1, 1);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 4 - Haze

function bubblesOf(s: GuardianSession): Entity[] {
    const list = ((s.data.get("bubbles") as Entity[] | undefined) ?? []).filter((e) => e.isValid);
    s.data.set("bubbles", list);
    return list;
}

const haze: AbilityDefinition = {
    id: "haze",
    name: "Haze",
    cooldown: TUNING.haze.cooldown,
    canUse({ session }) {
        return bubblesOf(session).length >= TUNING.haze.max ? "§eThree bubbles are already adrift" : undefined;
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.haze;
        const dim = guardian.dimension;
        const a = s.begin("breath", TIME.breathLength);
        s.setPose(Pose.Breath);
        s.setAnchor({ kind: "front", distance: 1.1, side: 0.5, up: 0.05, aim: true });

        a.at(TIME.breathImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const origin = vec.add(player.getHeadLocation(), vec.scale(dir, 1.3));
            origin.y -= 0.2;
            const burst = (at: Vector3): void => {
                blast(player, dim, at, T.radius, T.damage, T.edgeDamage, SND.bubbleBlast);
            };
            const bubble = launchShot(player, BUBBLE, origin, vec.scale(dir, T.speed), {
                lifetime: T.lifetime,
                radius: T.hitRadius,
                onHit: (_target, at) => burst(at),
                onBlock: (at) => burst(at),
                onExpire: (at) => fx.particle(dim, FX.haze, at), // it simply thins out
            });
            if (!bubble) return;
            bubblesOf(s).push(bubble);
            fx.sound(dim, SND.bubbleFire, origin, 0.8, 1);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- U - LAST LIGHT

/** The guardian hidden inside a host. */
interface Implant {
    session: GuardianSession;
    owner: Player;
    host: Entity;
    until: number;
    fired: boolean;
}

/** host entity id -> implant. One host carries one flame. */
const implants = new Map<string, Implant>();

function implantOf(s: GuardianSession): Implant | undefined {
    return s.data.get("implant") as Implant | undefined;
}

function hostFor(player: Player): Entity | undefined {
    try {
        for (const hit of player.getEntitiesFromViewDirection({ maxDistance: vec.rayReach(TUNING.lastLight.reach) })) {
            if (hit.distance > TUNING.lastLight.reach) continue;
            if (isLiving(player, hit.entity) && !implants.has(hit.entity.id)) return hit.entity;
        }
    } catch {
        /* nobody */
    }
    return undefined;
}

/** The guardian comes back out and takes its place behind the owner again. */
function comeBack(im: Implant, message: string | undefined): void {
    const s = im.session;
    if (implants.get(im.host.id) === im) implants.delete(im.host.id);
    if (implantOf(s) !== im) return;
    s.data.delete("implant");
    s.sealed = undefined;
    if (!s.ready) return;
    const g = s.entity;
    const a = s.begin("return", TIME.summonLength, true);
    s.setPose(Pose.Summon);
    s.setAnchor({ kind: "follow" });
    if (g && g.isValid) fx.sound(g.dimension, SND.summon, s.player.location, 0.9, 1.1);
    a.onEnd(() => s.resetStance());
    if (message) s.notify(message, system.currentTick, 50);
}

/** The host was attacked: the attacker is blown up and the fight is turned back. */
function lastLight(im: Implant, attacker: Entity): void {
    if (im.fired) return;
    im.fired = true;
    const T = TUNING.lastLight;
    const owner = im.owner;
    if (!owner.isValid) return;
    const dim = owner.dimension;
    // (an attacker that blew itself up is gone by now, and the host may be too)
    const where = attacker.isValid ? fx.bodyCenter(attacker) : im.host.isValid ? fx.bodyCenter(im.host) : { ...owner.location };

    // the blast everyone sees ...
    fx.sound(dim, SND.triggerVoice, im.host.isValid ? im.host.location : owner.location, 1, 1);
    fx.sound(dim, SND.triggerBlast, where, 1, 1);
    fx.particle(dim, FX.blast, where, fx.molang({ radius: T.blastRadius }));
    // ... and time starting to run backwards
    fx.sound(dim, SND.rewind, owner.location, 1, 1);
    fx.particle(dim, FX.rewind, { x: owner.location.x, y: owner.location.y + 1, z: owner.location.z }, fx.molang({ radius: 6, life: T.delay / 20 }));
    try {
        for (const p of dim.getPlayers({ location: owner.location, maxDistance: T.radius })) {
            p.camera.fade({ fadeColor: { red: 1, green: 0.82, blue: 0.55 }, fadeTime: { fadeInTime: T.delay / 20 - 0.1, holdTime: 0.1, fadeOutTime: 0.5 } });
        }
    } catch {
        /* cameras unavailable */
    }

    system.runTimeout(() => {
        if (!owner.isValid) return;
        const result = rewind.apply(owner, T.span, T.radius, im.host.isValid ? [im.host] : []);
        if (result) {
            for (const e of result.moved.slice(0, 32)) {
                if (e.isValid) fx.particle(e.dimension, FX.rewindMark, e.location);
            }
        }
        // what was done to the attacker is not undone: the blast goes with it into the past
        if (attacker.isValid) {
            const at = fx.bodyCenter(attacker);
            blast(owner, attacker.dimension, at, T.blastRadius, T.splash, T.splash / 2, SND.chargeBlast, attacker, T.damage);
        }
        comeBack(im, result ? `§6Turned back ${Math.round((system.currentTick - result.tick) / 20)}s` : "§7There was nothing to turn back to");
    }, T.delay);
}

/** Runs inside the damage before-event: read only, and anything that changes the world is deferred. */
function onHurtBefore(ev: EntityHurtBeforeEvent): boolean {
    if (implants.size === 0) return false;
    const im = implants.get(ev.hurtEntity.id);
    if (!im || im.fired) return false;
    const attacker = ev.damageSource.damagingEntity;
    if (!attacker || attacker.id === im.owner.id || attacker.id === im.host.id) return false;
    if (!im.owner.isValid || !isValidTarget(im.owner, attacker, true)) return false;
    ev.cancel = true; // the host is spared this blow
    system.run(() => lastLight(im, attacker));
    return true;
}

const lastLightAbility: AbilityDefinition = {
    id: "lastlight",
    name: "LAST LIGHT",
    cooldown: TUNING.lastLight.cooldown,
    ultimate: true,
    canUse({ player }) {
        return hostFor(player) ? undefined : "§eNo one within reach to carry the flame";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.lastLight;
        const dim = guardian.dimension;
        const host = hostFor(player);
        if (!host) return false;
        const a = s.begin("hide", TIME.hideLength);
        s.setPose(Pose.Hide);
        s.setAnchor({ kind: "entity", target: host, distance: 1.5 });
        fx.sound(dim, SND.hide, guardian.location, 1, 1);
        let hidden = false;
        a.at(TIME.hideImpact, () => {
            if (!host.isValid || implants.has(host.id) || !player.isValid) return;
            const im: Implant = { session: s, owner: player, host, until: system.currentTick + T.duration, fired: false };
            implants.set(host.id, im);
            s.data.set("implant", im);
            s.sealed = "§6The flame is hidden §7- Sneak+Jump calls it back";
            s.setPose(Pose.Hidden);
            s.setAnchor({ kind: "entity", target: host, distance: 0.1 });
            fx.particle(dim, FX.shockRing, fx.bodyCenter(host));
            hidden = true;
        });
        a.onEnd(() => {
            if (!hidden) s.resetStance();
        });
        return true;
    },
};

// --------------------------------------------------------------------------- definition

ledger.start(); // LAST LIGHT undoes block changes through the ledger
framework.onHurtBefore(onHurtBefore);

export const DuskLamplighter: GuardianDefinition = {
    id: "astral:dusk_lamplighter",
    number: 4,
    name: "DUSK LAMPLIGHTER",
    hudColor: "§6",
    entityType: "astral:dusk_lamplighter",
    poses: { idle: Pose.Idle, summon: Pose.Summon, desummon: Pose.Desummon },
    summonTicks: TIME.summonLength,
    desummonTicks: TIME.desummonLength,
    follow: { back: 1.1, side: -0.75, up: 0.45 },
    sounds: { summon: SND.summon, desummon: SND.desummon, switch: SND.switch, deny: SND.deny, ready: SND.tick },
    basicAttack,
    abilities: [rain, match, moth, haze, lastLightAbility],

    onSummon(s) {
        const g = s.entity;
        if (g && g.isValid) fx.sound(g.dimension, SND.name, g.location, 1, 1);
    },

    onDismiss(s) {
        // called back, or the owner is gone: every light it left goes out quietly
        const im = implantOf(s);
        if (im) {
            implants.delete(im.host.id);
            s.data.delete("implant");
        }
        s.sealed = undefined;
        s.data.delete("charge");
        const m = s.data.get("moth") as Entity | undefined;
        if (m && m.isValid) removeProp(m);
        s.data.delete("moth");
        for (const b of bubblesOf(s)) removeProp(b);
        rewind.forget(s.playerId);
    },

    onTick(s, now) {
        const p = s.player;
        if (now % 10 === 0) fx.particle(p.dimension, FX.ownerAura, p.location);
        // the fight is remembered while the Lamplighter is out, one note a second
        if (now % 20 === 0) rewind.record(p, TUNING.lastLight.record, now);

        const c = chargeOf(s);
        if (c) {
            const at = chargePoint(c);
            if (!at || now >= c.expires) {
                s.data.delete("charge");
                s.notify(at ? "§7The charge burned out" : "§7The charge was lost", now, 40);
            } else if (now % 10 === 0) {
                fx.particle(c.dimension, FX.mark, at);
            }
        }
        if (now % 10 === 0) {
            for (const b of bubblesOf(s)) fx.particle(b.dimension, FX.haze, b.location);
        }
        const im = implantOf(s);
        if (im && !im.fired) {
            let gone = !im.host.isValid || now >= im.until;
            if (!gone) {
                try {
                    const h = im.host.getComponent("minecraft:health");
                    gone = !h || !(h.currentValue > 0) || im.host.dimension.id !== p.dimension.id;
                } catch {
                    gone = true;
                }
            }
            if (gone) comeBack(im, "§7The flame returns");
        }
    },

    hudStatus(s, now) {
        const im = implantOf(s);
        if (im) return `§6HIDDEN §f${Math.max(0, Math.ceil((im.until - now) / 20))}s`;
        if (chargeOf(s)) return "§6CHARGE SET §7(use again to light it)";
        return undefined;
    },
};

