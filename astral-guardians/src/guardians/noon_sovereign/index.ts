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
    launchShot,
    spawnProp,
    targetsInCone,
    targetsInRadius,
    tryEffect,
    vec,
} from "../../framework/index.js";
import { Pose, TIME } from "./poses.js";

/**
 * Guardian No.002 - NOON SOVEREIGN
 *
 * A sun-king of gilded bronze and verdigris: where the Midnight Sentinel keeps the hour, the
 * Sovereign rules it. Its sundial casts no shadow at noon - and while there is no shadow, no time passes.
 *
 *   1  Sunstorm        - three seconds of contemptuous blows, then a launching finisher
 *   2  Zenith Kick     - one crushing kick that sends whatever stands in front flying
 *   3  Gnomon Volley   - a fan of seven spinning sun-shards; in stopped time they hang in the air
 *   4  Obelisk Fall    - a colossal obelisk drops out of the sky onto the point you look at
 *   U  HIGH NOON       - time stops for nine seconds
 */

/** Balance numbers. Damage in half-hearts, times in ticks (20 = 1 s), distances in blocks. */
export const TUNING = {
    basic: { damage: 4, reach: 4.5, interval: 8 },
    sunstorm: { cooldown: 240, hits: 30, damage: 1, range: 4.8, finisher: 6, finisherKnockback: 1.2 },
    kick: { cooldown: 120, damage: 12, range: 4.6, knockback: 2.6, lift: 0.75 },
    volley: { cooldown: 140, shards: 7, spread: 36, damage: 4, speed: 1.6, lifetime: 40, radius: 0.65 },
    obelisk: { cooldown: 500, range: 24, radius: 3.6, damage: 20, edgeDamage: 12, knockback: 1.6 },
    timestop: {
        cooldown: 1800,
        duration: 180,
        radius: 16,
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
            "astral:obelisk",
        ],
    },
};

const SHARD = "astral:sun_shard";
const OBELISK = "astral:obelisk";

const SND = {
    summon: "astral.summon",
    desummon: "astral.desummon",
    switch: "astral.switch",
    deny: "astral.deny",
    tick: "astral.tick",
    swing: "astral.swing",
    hit: "astral.hit",
    barrageVoice: "astral.sov_barrage_voice",
    barrageEndVoice: "astral.sov_barrage_end_voice",
    kickSwing: "astral.sov_kick_swing",
    kickHit: "astral.sov_kick_hit",
    bladeThrow: "astral.sov_blade_throw",
    bladeHit: "astral.sov_blade_hit",
    obeliskVoice: "astral.sov_obelisk_voice",
    obeliskFall: "astral.sov_obelisk_fall",
    obeliskImpact: "astral.sov_obelisk_impact",
    timestopVoice: "astral.sov_timestop_voice",
    timestopStart: "astral.sov_timestop_start",
    timestopAmbience: "astral.sov_timestop_ambience",
    timestopEndVoice: "astral.sov_timestop_end_voice",
    timestopEnd: "astral.sov_timestop_end",
} as const;

const FX = {
    hitSpark: "astral:sov_hit_spark",
    hitFlash: "astral:sov_hit_flash",
    impactSparks: "astral:sov_impact_sparks",
    shockRing: "astral:sov_shock_ring",
    ownerAura: "astral:sov_owner_aura",
    wave: "astral:sov_timestop_wave",
    motes: "astral:sov_timestop_motes",
    resume: "astral:sov_timestop_resume",
    mark: "astral:sov_frozen_mark",
    frozenHit: "astral:sov_frozen_hit",
    dust: "astral:obelisk_dust",
} as const;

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

/** Rotate a direction about the vertical axis by `deg` degrees. */
function yawed(dir: Vector3, deg: number): Vector3 {
    const r = deg * vec.DEG;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return { x: dir.x * c - dir.z * s, y: dir.y, z: dir.x * s + dir.z * c };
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
        fx.sound(dim, SND.swing, guardian.location, 0.8, vec.rand(1.05, 1.25));
        a.at(TIME.attackImpact, () => {
            if (!target || !target.isValid || !guardian.isValid || !player.isValid) return;
            if (vec.distance(target.location, guardian.location) > T.reach + 1.5) return;
            const dir = vec.sub(target.location, player.location);
            if (dealDamage(player, target, T.damage, { pierce: true, knockback: { dir, h: 0.3, v: 0.08 } })) {
                const at = fx.bodyCenter(target);
                hitFx(dim, at);
                fx.sound(dim, SND.hit, at, 0.9, vec.rand(1.05, 1.2));
            }
        });
        a.onEnd(() => s.resetStance());
    },
};

// --------------------------------------------------------------------------- 1 - Sunstorm

const sunstorm: AbilityDefinition = {
    id: "sunstorm",
    name: "Sunstorm",
    cooldown: TUNING.sunstorm.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.sunstorm;
        const dim = guardian.dimension;
        const finisherAt = T.hits * TIME.barrageBeat;
        const a = s.begin("sunstorm", finisherAt + TIME.barrageEndLength);
        s.setPose(Pose.Barrage);
        s.setAnchor({ kind: "front", distance: 1.5, side: -0.55, up: 0.05, aim: true });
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
            if (targets.length > 0) fx.sound(dim, SND.hit, fx.bodyCenter(targets[0]), 0.7, 1.05 + i * 0.012);
            else if (i % 2 === 0) fx.sound(dim, SND.swing, chest(guardian), 0.45, 1.25 + (i % 4) * 0.05);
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
                // the Sovereign's last word sends its audience skywards
                dealDamage(player, t, T.finisher, { pierce: true, knockback: { dir, h: T.finisherKnockback, v: 0.85 } });
                impactFx(dim, fx.bodyCenter(t));
            }
            const at = targets.length > 0 ? fx.bodyCenter(targets[0]) : vec.add(chest(guardian), vec.scale(dir, 2));
            fx.sound(dim, SND.hit, at, 1, 0.75);
            if (targets.length === 0) fx.particle(dim, FX.shockRing, at);
        });
        a.onEnd((reason) => {
            if (reason === "cancel" && guardian.isValid) fx.stopSoundNear(dim, guardian.location, 40, SND.barrageVoice);
            s.resetStance();
        });
        return true;
    },
};

// --------------------------------------------------------------------------- 2 - Zenith Kick

const kick: AbilityDefinition = {
    id: "kick",
    name: "Zenith Kick",
    cooldown: TUNING.kick.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.kick;
        const dim = guardian.dimension;
        const a = s.begin("kick", TIME.kickLength);
        s.setPose(Pose.Kick);
        s.setAnchor({ kind: "front", distance: 1.4, side: -0.4, up: 0.1, aim: true });
        fx.sound(dim, SND.kickSwing, guardian.location, 1, 1);

        a.at(TIME.kickImpact, () => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const victims = targetsInCone(player, player.getHeadLocation(), dir, T.range, 0.8, 3);
            for (const t of victims) {
                dealDamage(player, t, T.damage, { pierce: true, knockback: { dir, h: T.knockback, v: T.lift } });
                impactFx(dim, fx.bodyCenter(t));
            }
            if (victims.length > 0) fx.sound(dim, SND.kickHit, fx.bodyCenter(victims[0]), 1, 1);
            else fx.particle(dim, FX.shockRing, vec.add(chest(guardian), vec.scale(dir, 2)));
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 3 - Gnomon Volley

const volley: AbilityDefinition = {
    id: "volley",
    name: "Gnomon Volley",
    cooldown: TUNING.volley.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.volley;
        const dim = guardian.dimension;
        const a = s.begin("volley", TIME.volleyLength);
        s.setPose(Pose.Volley);
        s.setAnchor({ kind: "front", distance: 1.2, side: -0.7, up: 0.05, aim: true });
        fx.sound(dim, SND.bladeThrow, guardian.location, 1, 1);

        a.at(TIME.volleyRelease, () => {
            if (!guardian.isValid || !player.isValid) return;
            const dir = viewDir(player);
            const origin = vec.add(player.getHeadLocation(), vec.scale(dir, 1.1));
            origin.y -= 0.25;
            for (let i = 0; i < T.shards; i++) {
                const angle = T.shards > 1 ? (i / (T.shards - 1) - 0.5) * T.spread : 0;
                const d = yawed(dir, angle);
                launchShot(player, SHARD, vec.add(origin, vec.scale(d, 0.3)), vec.scale(d, T.speed), {
                    lifetime: T.lifetime,
                    radius: T.radius,
                    onHit: (target, at) => {
                        if (!player.isValid) return;
                        dealDamage(player, target, T.damage, { pierce: true, knockback: { dir: d, h: 0.35, v: 0.1 } });
                        hitFx(dim, at);
                        fx.sound(dim, SND.bladeHit, at, 0.9, vec.rand(0.95, 1.15));
                    },
                    onBlock: (at) => {
                        fx.particle(dim, FX.hitFlash, at);
                        fx.sound(dim, SND.bladeHit, at, 0.5, 1.3);
                    },
                });
            }
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 4 - Obelisk Fall

/** Where the obelisk should land: on the aimed enemy, else where the owner's gaze meets the ground. */
function decreePoint(player: Player, range: number): Vector3 {
    const target = aimTarget(player, range);
    if (target) return { ...target.location };
    try {
        const hit = player.getBlockFromViewDirection({ maxDistance: vec.rayReach(range), includeLiquidBlocks: false, includePassableBlocks: false });
        if (hit) {
            const p = vec.add(hit.block.location, hit.faceLocation);
            return { x: p.x, y: Math.ceil(p.y - 0.01), z: p.z };
        }
    } catch {
        /* nothing in sight */
    }
    const flat = vec.normalize(vec.horizontal(viewDir(player)), vec.yawForward(player.getRotation().y));
    return vec.add(player.location, vec.scale(flat, 8));
}

const obelisk: AbilityDefinition = {
    id: "obelisk",
    name: "Obelisk Fall",
    cooldown: TUNING.obelisk.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.obelisk;
        const dim = guardian.dimension;
        const point = decreePoint(player, T.range);
        const a = s.begin("obelisk", TIME.decreeLength);
        s.setPose(Pose.Decree);
        s.setAnchor({ kind: "follow", offset: { back: 0.6, side: 0, up: 1.3 } });
        fx.sound(dim, SND.obeliskVoice, guardian.location, 1, 1);

        a.at(TIME.decreeDrop, () => {
            // the monument's own animation carries it down; the script only decides when it lands
            spawnProp(dim, OBELISK, point, 70, player.isValid ? player.getRotation().y : 0);
            fx.sound(dim, SND.obeliskFall, point, 1, 1);
            fx.particle(dim, FX.shockRing, { x: point.x, y: point.y + 0.2, z: point.z });
        });
        a.at(TIME.decreeImpact, () => {
            const ground = { x: point.x, y: point.y + 0.5, z: point.z };
            fx.sound(dim, SND.obeliskImpact, ground, 1, 1);
            fx.particle(dim, FX.dust, ground);
            impactFx(dim, { x: point.x, y: point.y + 1, z: point.z });
            if (!player.isValid) return;
            for (const t of targetsInRadius(player, { x: point.x, y: point.y + 1, z: point.z }, T.radius)) {
                const away = vec.sub(t.location, point);
                const near = vec.length(vec.horizontal(away)) <= T.radius * 0.55;
                dealDamage(player, t, near ? T.damage : T.edgeDamage, {
                    pierce: true,
                    knockback: { dir: vec.length(vec.horizontal(away)) > 0.05 ? away : viewDir(player), h: T.knockback, v: 0.6 },
                });
                tryEffect(t, "slowness", 40, 2);
            }
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- U - HIGH NOON

const timestop: AbilityDefinition = {
    id: "timestop",
    name: "HIGH NOON",
    cooldown: TUNING.timestop.cooldown,
    ultimate: true,
    canUse({ session }) {
        return freeze.zoneOf(session.playerId) ? "§eTime is already stopped" : undefined;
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
                    ambienceTicks: T.duration + 40, // one nine-second bed, never replayed
                    endSound: SND.timestopEnd,
                    endVoice: SND.timestopEndVoice,
                    waveParticle: FX.wave,
                    motesParticle: FX.motes,
                    resumeParticle: FX.resume,
                    markParticle: FX.mark,
                    hitParticle: FX.frozenHit,
                    fog: "astral:noon_fog",
                    flash: { red: 1.0, green: 0.93, blue: 0.62 },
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

export const NoonSovereign: GuardianDefinition = {
    id: "astral:noon_sovereign",
    number: 2,
    name: "NOON SOVEREIGN",
    hudColor: "§6",
    entityType: "astral:noon_sovereign",
    poses: { idle: Pose.Idle, summon: Pose.Summon, desummon: Pose.Desummon },
    summonTicks: TIME.summonLength,
    desummonTicks: TIME.desummonLength,
    follow: { back: 1.0, side: -0.7, up: 0.5 },
    sounds: { summon: SND.summon, desummon: SND.desummon, switch: SND.switch, deny: SND.deny, ready: SND.tick },
    basicAttack,
    abilities: [sunstorm, kick, volley, obelisk, timestop],

    onDismiss(s) {
        freeze.end(s.playerId, system.currentTick, true);
    },

    onTick(s, now) {
        if (now % 10 !== 0) return;
        const p = s.player;
        fx.particle(p.dimension, FX.ownerAura, p.location);
    },

    hudStatus(s, now) {
        const left = freeze.remaining(s.playerId, now);
        if (left > 0) return `§e§lTIME STOPPED§r §f${(left / 20).toFixed(1)}s`;
        return undefined;
    },
};
