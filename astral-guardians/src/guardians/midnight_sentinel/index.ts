import { Dimension, Entity, Player, Vector3, system } from "@minecraft/server";
import { PROP } from "../../config.js";
import {
    AbilityDefinition,
    BasicAttackDefinition,
    GuardianDefinition,
    GuardianSession,
    aimTarget,
    dealDamage,
    freeze,
    fx,
    isValidTarget,
    targetsInCone,
    targetsOnLine,
    tryEffect,
    vec,
} from "../../framework/index.js";
import { Pose, TIME } from "./poses.js";

/**
 * Guardian No.001 - MIDNIGHT SENTINEL
 *
 * A clockwork knight that keeps the hour for its owner.
 *
 *   1  Thousand Ticks   - a three-second flurry of blows, one every tenth of a second, then the "tock"
 *   2  Long Hand        - a blade of light, long as a clock hand, pierces everything on a line
 *   3  Dead Center      - winds up and lands one perfectly placed, armour-shaking blow on the target you look at
 *   4  Counter-Clock    - a short guard; the next attacker's blow is turned back on them
 *   U  ZERO HOUR        - time stops around the owner
 */

/** Balance numbers. Damage is in half-hearts, times in ticks (20 = 1 s), distances in blocks. */
export const TUNING = {
    basic: { damage: 4, reach: 4.5, interval: 8 },
    flurry: { cooldown: 240, hits: 30, damage: 1, range: 4.8, finisher: 7, finisherKnockback: 1.5 },
    lance: { cooldown: 100, damage: 9, range: 16, radius: 0.9 },
    heavy: { cooldown: 160, damage: 16, range: 14, knockback: 1.9 },
    counter: { cooldown: 160, window: 30, damage: 10, reflect: 1.0, maxReflect: 10, reach: 24 },
    timestop: {
        cooldown: 1200,
        duration: 100,
        radius: 16,
        /** Freeze other players too (still requires PvP to be enabled). */
        affectPlayers: true,
        maxEntities: 96,
        excludeTypes: [
            "minecraft:ender_dragon",
            "minecraft:ender_crystal",
            "minecraft:tnt",
            "minecraft:npc",
            "minecraft:agent",
            "minecraft:painting",
            "minecraft:leash_knot",
            "minecraft:lightning_bolt",
            "minecraft:fishing_hook",
        ],
    },
};

const SND = {
    summon: "astral.summon",
    desummon: "astral.desummon",
    switch: "astral.switch",
    deny: "astral.deny",
    tick: "astral.tick",
    swing: "astral.swing",
    hit: "astral.hit",
    cry: "astral.cry",
    heavyCharge: "astral.heavy_charge",
    heavyHit: "astral.heavy_hit",
    barrageVoice: "astral.barrage_voice",
    barrageEndVoice: "astral.barrage_end_voice",
    lanceFire: "astral.lance_fire",
    lanceHit: "astral.lance_hit",
    counterReady: "astral.counter_ready",
    counterTrigger: "astral.counter_trigger",
    timestopVoice: "astral.timestop_voice",
    timestopStart: "astral.timestop_start",
    timestopAmbience: "astral.timestop_ambience",
    timestopEnd: "astral.timestop_end",
} as const;

const FX = {
    hitSpark: "astral:hit_spark",
    hitFlash: "astral:hit_flash",
    impactSparks: "astral:impact_sparks",
    shockRing: "astral:shock_ring",
    lancePoint: "astral:lance_point",
    counterFlash: "astral:counter_flash",
    ownerAura: "astral:owner_aura",
    wave: "astral:timestop_wave",
    motes: "astral:timestop_motes",
    resume: "astral:timestop_resume",
    mark: "astral:frozen_mark",
    frozenHit: "astral:frozen_hit",
} as const;

/** Where the Sentinel's blows come from: roughly its chest. */
function chest(g: Entity): Vector3 {
    const l = g.location;
    return { x: l.x, y: l.y + 1.8, z: l.z };
}

function jitter(p: Vector3, r: number): Vector3 {
    return { x: p.x + vec.rand(-r, r), y: p.y + vec.rand(-r, r), z: p.z + vec.rand(-r, r) };
}

function hitFx(dim: Dimension, at: Vector3): void {
    fx.particle(dim, FX.hitSpark, at);
    fx.particle(dim, FX.hitFlash, at);
}

function impactFx(dim: Dimension, at: Vector3): void {
    fx.particle(dim, FX.impactSparks, at);
    fx.particle(dim, FX.shockRing, at);
    fx.particle(dim, FX.hitFlash, at);
}

function viewDir(p: Player): Vector3 {
    try {
        return vec.normalize(p.getViewDirection());
    } catch {
        return { x: 0, y: 0, z: 1 };
    }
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
        fx.sound(dim, SND.swing, guardian.location, 0.8, vec.rand(0.95, 1.15));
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

// --------------------------------------------------------------------------- 1 - Thousand Ticks

const flurry: AbilityDefinition = {
    id: "flurry",
    name: "Thousand Ticks",
    cooldown: TUNING.flurry.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.flurry;
        const dim = guardian.dimension;
        const finisherAt = T.hits * TIME.barrageBeat;
        const a = s.begin("flurry", finisherAt + TIME.barrageEndLength);
        s.setPose(Pose.Barrage);
        s.setAnchor({ kind: "front", distance: 1.5, side: 0.55, up: 0.05, aim: true });
        fx.sound(dim, SND.barrageVoice, guardian.location, 1, 1);

        a.every(0, finisherAt - TIME.barrageBeat, TIME.barrageBeat, (i) => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const targets = targetsInCone(player, player.getHeadLocation(), dir, T.range, 0.78, 6);
            for (const t of targets) {
                dealDamage(player, t, T.damage, { pierce: true, pin: true }); // held under the hail of blows
                fx.particle(dim, FX.hitSpark, jitter(fx.bodyCenter(t), 0.35));
                if (i % 6 === 0) tryEffect(t, "slowness", 14, 3);
            }
            if (targets.length > 0) fx.sound(dim, SND.hit, fx.bodyCenter(targets[0]), 0.7, 0.9 + i * 0.012);
            else if (i % 2 === 0) fx.sound(dim, SND.swing, chest(guardian), 0.45, 1.1 + (i % 4) * 0.05);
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
                impactFx(dim, fx.bodyCenter(t));
            }
            const at = targets.length > 0 ? fx.bodyCenter(targets[0]) : vec.add(chest(guardian), vec.scale(dir, 2));
            fx.sound(dim, SND.hit, at, 1, 0.65);
            if (targets.length === 0) fx.particle(dim, FX.shockRing, at);
        });
        a.onEnd((reason) => {
            if (reason === "cancel" && guardian.isValid) fx.stopSoundNear(dim, guardian.location, 40, SND.barrageVoice);
            s.resetStance();
        });
        return true;
    },
};

// --------------------------------------------------------------------------- 2 - Long Hand

const lance: AbilityDefinition = {
    id: "lance",
    name: "Long Hand",
    cooldown: TUNING.lance.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.lance;
        const dim = guardian.dimension;
        const a = s.begin("lance", TIME.lanceLength);
        s.setPose(Pose.Lance);
        s.setAnchor({ kind: "front", distance: 1.25, side: 0.75, up: 0.05, aim: true });
        fx.sound(dim, SND.cry, guardian.location, 0.9, 1);

        a.at(TIME.lanceImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            // what gets hit is decided on the owner's exact line of sight ...
            const eye = vec.add(player.getHeadLocation(), vec.scale(dir, 0.8));
            let reach = T.range;
            try {
                const hit = dim.getBlockFromRay(eye, dir, {
                    maxDistance: vec.rayReach(T.range), // whole blocks only for the engine; clamped to the range below
                    includeLiquidBlocks: false,
                    includePassableBlocks: false,
                });
                if (hit) reach = vec.clamp(vec.distance(eye, vec.add(hit.block.location, hit.faceLocation)), 0.5, T.range);
            } catch {
                /* ray left the loaded world: keep full range */
            }
            const end = vec.add(eye, vec.scale(dir, reach));
            // ... while the blade of light is drawn from the Sentinel's fist, beside the owner, to that same point
            const start = vec.add(eye, vec.scale(vec.yawRight(player.getRotation().y), 0.6));
            fx.sound(dim, SND.lanceFire, start, 1, 1);
            fx.line(dim, FX.lancePoint, start, end, 0.55, 30);
            let voiced = 0;
            for (const t of targetsOnLine(player, eye, end, T.radius, 10)) {
                if (!dealDamage(player, t, T.damage, { pierce: true, knockback: { dir, h: 0.9, v: 0.25 } })) continue;
                const at = fx.bodyCenter(t);
                hitFx(dim, at);
                if (voiced++ < 3) fx.sound(dim, SND.lanceHit, at, 0.9, vec.rand(0.95, 1.1));
            }
            if (reach < T.range - 0.01) fx.particle(dim, FX.hitFlash, end);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 3 - Dead Center

const heavy: AbilityDefinition = {
    id: "heavy",
    name: "Dead Center",
    cooldown: TUNING.heavy.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.heavy;
        const dim = guardian.dimension;
        const target = aimTarget(player, T.range);
        const a = s.begin("heavy", TIME.heavyLength);
        s.setPose(Pose.Heavy);
        s.setAnchor(target
            ? { kind: "entity", target, distance: 2.5 }
            : { kind: "front", distance: 1.5, side: 0.55, up: 0.05, aim: true });
        fx.sound(dim, SND.heavyCharge, guardian.location, 1, 1);

        a.at(TIME.heavyImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const origin = chest(guardian);
            const locked = target && target.isValid && isValidTarget(player, target, true) ? target : undefined;
            const dir = locked ? vec.normalize(vec.sub(fx.bodyCenter(locked), origin), viewDir(player)) : viewDir(player);
            const victims = locked ? [locked] : targetsInCone(player, player.getHeadLocation(), dir, 5.0, 0.85, 3, true);
            for (const t of victims) {
                dealDamage(player, t, T.damage, { pierce: true, knockback: { dir, h: T.knockback, v: 0.5 } });
                tryEffect(t, "slowness", 30, 3);
                impactFx(dim, fx.bodyCenter(t));
            }
            const at = victims.length > 0 ? fx.bodyCenter(victims[0]) : vec.add(origin, vec.scale(dir, 2.2));
            fx.sound(dim, SND.heavyHit, at, 1, 1);
            if (victims.length === 0) fx.particle(dim, FX.shockRing, at);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 4 - Counter-Clock

const counter: AbilityDefinition = {
    id: "counter",
    name: "Counter-Clock",
    cooldown: TUNING.counter.cooldown,
    activate({ session: s, guardian, now }) {
        const T = TUNING.counter;
        const a = s.begin("counter", T.window);
        s.setPose(Pose.CounterStance);
        s.setAnchor({ kind: "front", distance: 0.95, side: 0.3 });
        fx.sound(guardian.dimension, SND.counterReady, guardian.location, 1, 1);
        let riposted = false;
        s.guard = {
            until: now + T.window,
            onHit: (attacker, damage, projectile) => {
                if (riposted) return;
                riposted = true;
                riposte(s, attacker, damage, projectile);
            },
        };
        a.onEnd(() => {
            if (riposted) return; // the riposte has taken over
            s.guard = undefined;
            s.resetStance();
        });
        return true;
    },
};

function riposte(s: GuardianSession, attacker: Entity | undefined, damage: number, projectile: Entity | undefined): void {
    const player = s.player;
    const guardian = s.entity;
    if (!guardian || !guardian.isValid || !player.isValid || s.state !== "active") {
        s.guard = undefined;
        return;
    }
    const T = TUNING.counter;
    const dim = guardian.dimension;
    const now = system.currentTick;
    const a = s.begin("riposte", TIME.counterHitLength);
    // nothing gets through while the answer is being delivered
    s.guard = { until: now + TIME.counterHitLength, onHit: () => undefined };
    s.setPose(Pose.CounterHit);
    const target = attacker && attacker.isValid && isValidTarget(player, attacker, true)
        && vec.distance(attacker.location, player.location) <= T.reach ? attacker : undefined;
    if (target) s.setAnchor({ kind: "entity", target, distance: 2.4 });
    fx.sound(dim, SND.counterTrigger, player.location, 1, 1);
    fx.particle(dim, FX.counterFlash, vec.add(player.location, { x: 0, y: 1.2, z: 0 }));
    if (projectile && projectile.isValid) {
        try {
            const v = projectile.getVelocity(); // send it back the way it came
            projectile.clearVelocity();
            projectile.applyImpulse(vec.scale(v, -1.2));
        } catch {
            /* already despawned */
        }
    }
    a.at(TIME.counterHitImpact, () => {
        if (!target || !target.isValid || !player.isValid) return;
        const dir = vec.sub(target.location, player.location);
        const amount = T.damage + Math.min(T.maxReflect, Math.max(0, damage) * T.reflect);
        dealDamage(player, target, amount, { pierce: true, knockback: { dir, h: 1.7, v: 0.5 } });
        tryEffect(target, "slowness", 40, 3);
        tryEffect(target, "weakness", 60, 1);
        const at = fx.bodyCenter(target);
        impactFx(dim, at);
        fx.sound(dim, SND.heavyHit, at, 0.9, 1.15);
    });
    a.onEnd(() => {
        s.guard = undefined;
        s.resetStance();
    });
}

// --------------------------------------------------------------------------- U - ZERO HOUR

const timestop: AbilityDefinition = {
    id: "timestop",
    name: "ZERO HOUR",
    cooldown: TUNING.timestop.cooldown,
    ultimate: true,
    canUse({ session }) {
        return freeze.zoneOf(session.playerId) ? "§dTime is already stopped" : undefined;
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.timestop;
        const dim = guardian.dimension;
        const a = s.begin("timestop", TIME.timestopCastLength);
        s.setPose(Pose.TimestopCast);
        s.setAnchor({ kind: "follow", offset: { back: 0.9, side: 0, up: 0.9 } });
        fx.sound(dim, SND.timestopVoice, guardian.location, 1, 1);

        a.at(TIME.timestopCastImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const zone = freeze.start(player, {
                radius: T.radius,
                duration: T.duration,
                exempt: [guardian],
                affectPlayers: T.affectPlayers,
                excludeTypes: T.excludeTypes,
                maxEntities: T.maxEntities,
                effects: {
                    startSound: SND.timestopStart,
                    ambienceSound: SND.timestopAmbience,
                    ambienceTicks: 100,
                    endSound: SND.timestopEnd,
                    waveParticle: FX.wave,
                    motesParticle: FX.motes,
                    resumeParticle: FX.resume,
                    markParticle: FX.mark,
                    hitParticle: FX.frozenHit,
                    fog: "astral:timestop_fog",
                },
                onEnd: () => timeResumed(s),
            }, system.currentTick);
            if (zone) s.setProp(PROP.tsActive, true);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

function timeResumed(s: GuardianSession): void {
    s.setProp(PROP.tsActive, false);
    if (!s.ready || s.busy) return;
    const a = s.begin("resume", TIME.resumeLength, true);
    s.setPose(Pose.Resume);
    a.onEnd(() => s.resetStance());
}

// --------------------------------------------------------------------------- definition

export const MidnightSentinel: GuardianDefinition = {
    id: "astral:midnight_sentinel",
    number: 1,
    name: "MIDNIGHT SENTINEL",
    entityType: "astral:midnight_sentinel",
    poses: { idle: Pose.Idle, summon: Pose.Summon, desummon: Pose.Desummon },
    summonTicks: TIME.summonLength,
    desummonTicks: TIME.desummonLength,
    follow: { back: 1.0, side: 0.7, up: 0.45 },
    sounds: { summon: SND.summon, desummon: SND.desummon, switch: SND.switch, deny: SND.deny, ready: SND.tick },
    basicAttack,
    abilities: [flurry, lance, heavy, counter, timestop],

    onDismiss(s) {
        // the Sentinel sustains stopped time; without it the clock runs again
        freeze.end(s.playerId, system.currentTick, true);
    },

    onTick(s, now) {
        if (now % 10 !== 0) return;
        const p = s.player;
        fx.particle(p.dimension, FX.ownerAura, p.location);
    },

    hudStatus(s, now) {
        const left = freeze.remaining(s.playerId, now);
        if (left > 0) return `§d§lTIME STOPPED§r §f${(left / 20).toFixed(1)}s`;
        if (s.guard) return "§b§lGUARD";
        return undefined;
    },
};
