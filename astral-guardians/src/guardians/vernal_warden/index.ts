import { Dimension, Entity, EntityHurtBeforeEvent, Player, Vector3, system, world } from "@minecraft/server";
import { IGNORED_FAMILIES } from "../../config.js";
import {
    AbilityDefinition,
    BasicAttackDefinition,
    GuardianDefinition,
    GuardianSession,
    Loan,
    aimTarget,
    borrowBlock,
    dealDamage,
    framework,
    fx,
    isValidTarget,
    launchDrone,
    removeProp,
    returnBlock,
    spawnProp,
    startLoans,
    targetsInCone,
    targetsInRadius,
    tryEffect,
    vec,
} from "../../framework/index.js";
import { Pose, TIME } from "./poses.js";

/**
 * Guardian No.005 - VERNAL WARDEN
 *
 * A keeper of living wood and gold leaf. Whatever it touches remembers that it could be alive.
 *
 *   1  Budburst    - three seconds of rapid blows, then a finisher
 *   2  Wild Seed   - a block becomes a sproutling that hunts for you and then turns back into
 *                    the block; with an enemy close by, a snaring bramble grows from it instead
 *   3  Graft       - heals the creature you look at, or yourself
 *   4  Thornbloom  - a flower that returns every blow you take to the one who struck it
 *   U  QUICKENING  - pours life into an enemy until its senses outrun its body
 */

/** Balance numbers. Damage / healing in half-hearts, times in ticks (20 = 1 s), distances in blocks. */
export const TUNING = {
    basic: { damage: 4, reach: 4.5, interval: 8 },
    budburst: { cooldown: 240, hits: 30, damage: 1, range: 4.8, finisher: 7, finisherKnockback: 1.4 },
    seed: {
        cooldown: 160, reach: 6, snareNear: 3.5,
        sproutLife: 300, sproutSpeed: 0.28, sproutSense: 12, bite: 3, biteEvery: 16, perOwner: 3, global: 24,
        brambleLife: 120, brambleRadius: 2.5, brambleDamage: 1, brambleEvery: 10, bramblesPerOwner: 2,
    },
    graft: { cooldown: 300, range: 10, heal: 10, selfHeal: 6 },
    bloom: { cooldown: 400, reach: 6, life: 200, ward: 6, cap: 20 },
    quickening: { cooldown: 1400, range: 16, spread: 4, maxTargets: 4, damage: 6, duration: 160, beat: 16 },
};

const SPROUT = "astral:sproutling";
const BRAMBLE = "astral:bramble";
const BLOOM = "astral:thornbloom";

const SND = {
    summon: "astral.summon",
    desummon: "astral.desummon",
    switch: "astral.switch",
    deny: "astral.deny",
    tick: "astral.tick",
    swing: "astral.swing",
    hit: "astral.hit",
    name: "astral.vrn_name_voice",
    barrageVoice: "astral.vrn_barrage_voice",
    barrageEndVoice: "astral.vrn_barrage_end_voice",
    life: "astral.vrn_life",
    revert: "astral.vrn_revert",
    bite: "astral.vrn_bite",
    grow: "astral.vrn_grow",
    snare: "astral.vrn_snare",
    heal: "astral.vrn_heal",
    bloom: "astral.vrn_bloom",
    reflect: "astral.vrn_reflect",
    overloadVoice: "astral.vrn_overload_voice",
    overloadHit: "astral.vrn_overload_hit",
    heartbeat: "astral.vrn_heartbeat",
} as const;

const FX = {
    hitSpark: "astral:vrn_hit_spark",
    hitFlash: "astral:vrn_hit_flash",
    impactSparks: "astral:vrn_impact_sparks",
    shockRing: "astral:vrn_shock_ring",
    ownerAura: "astral:vrn_owner_aura",
    life: "astral:vrn_life",
    revert: "astral:vrn_revert",
    heal: "astral:vrn_heal",
    snare: "astral:vrn_snare",
    reflect: "astral:vrn_reflect",
    overload: "astral:vrn_overload",
} as const;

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

function live<T extends Entity>(s: GuardianSession, key: string): T[] {
    const list = ((s.data.get(key) as T[] | undefined) ?? []).filter((e) => e.isValid);
    s.data.set(key, list);
    return list;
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
        fx.sound(dim, SND.swing, guardian.location, 0.8, vec.rand(1.0, 1.2));
        a.at(TIME.attackImpact, () => {
            if (!target || !target.isValid || !guardian.isValid) return;
            if (vec.distance(target.location, guardian.location) > T.reach + 1.5) return;
            const dir = vec.sub(target.location, player.location);
            if (dealDamage(player, target, T.damage, { pierce: true, knockback: { dir, h: 0.3, v: 0.08 } })) {
                const at = fx.bodyCenter(target);
                hitFx(dim, at);
                fx.sound(dim, SND.hit, at, 0.9, vec.rand(1.0, 1.2));
            }
        });
        a.onEnd(() => s.resetStance());
    },
};

// --------------------------------------------------------------------------- 1 - Budburst

const budburst: AbilityDefinition = {
    id: "budburst",
    name: "Budburst",
    cooldown: TUNING.budburst.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.budburst;
        const dim = guardian.dimension;
        const finisherAt = T.hits * TIME.barrageBeat;
        const a = s.begin("budburst", finisherAt + TIME.barrageEndLength);
        s.setPose(Pose.Barrage);
        s.setAnchor({ kind: "front", distance: 1.5, side: -0.5, up: 0.05, aim: true });
        fx.sound(dim, SND.barrageVoice, guardian.location, 1, 1);
        a.every(0, finisherAt - TIME.barrageBeat, TIME.barrageBeat, (i) => {
            if (!guardian.isValid || !player.isValid) return;
            const targets = targetsInCone(player, player.getHeadLocation(), viewDir(player), T.range, 0.78, 6);
            for (const t of targets) {
                dealDamage(player, t, T.damage, { pierce: true, pin: true });
                fx.particle(dim, FX.hitSpark, jitter(fx.bodyCenter(t), 0.35));
                if (i % 6 === 0) tryEffect(t, "slowness", 14, 3);
            }
            if (targets.length > 0) fx.sound(dim, SND.hit, fx.bodyCenter(targets[0]), 0.7, 1.0 + i * 0.012);
            else if (i % 2 === 0) fx.sound(dim, SND.swing, chest(guardian), 0.45, 1.2 + (i % 4) * 0.05);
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

// --------------------------------------------------------------------------- 2 - Wild Seed

/** A block that is, for the moment, a creature. */
interface Sprout {
    entity: Entity;
    loan: Loan;
}

/** Every sproutling in the world, whoever made it: entity id -> the block it must turn back into. */
const sprouts = new Map<string, Sprout>();

/** The creature is gone (its time ran out, its owner left, something removed it): the block comes back. */
function settleSprouts(): void {
    for (const [id, sp] of sprouts) {
        if (sp.entity.isValid) continue;
        sprouts.delete(id);
        if (returnBlock(sp.loan)) {
            const at = { x: sp.loan.location.x + 0.5, y: sp.loan.location.y + 0.5, z: sp.loan.location.z + 0.5 };
            fx.particle(sp.loan.dimension, FX.revert, at);
            fx.sound(sp.loan.dimension, SND.revert, at, 0.8, 1);
        }
    }
}

function aimedBlock(player: Player, reach: number) {
    try {
        // raycast distances are whole blocks to the engine (vec.rayReach); the real reach is checked on the hit
        const hit = player.getBlockFromViewDirection({ maxDistance: vec.rayReach(reach), includeLiquidBlocks: false, includePassableBlocks: false });
        if (!hit) return undefined;
        const point = vec.add(hit.block.location, hit.faceLocation);
        return vec.distance(player.getHeadLocation(), point) <= reach + 0.3 ? hit.block : undefined;
    } catch {
        return undefined;
    }
}

const seed: AbilityDefinition = {
    id: "seed",
    name: "Wild Seed",
    cooldown: TUNING.seed.cooldown,
    canUse({ player }) {
        return aimedBlock(player, TUNING.seed.reach) ? undefined : "§eLook at a block within reach";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.seed;
        const dim = guardian.dimension;
        const block = aimedBlock(player, T.reach);
        if (!block) return false;
        const cell = { ...block.location };
        const top = { x: cell.x + 0.5, y: cell.y + 1, z: cell.z + 0.5 };
        const mid = { x: cell.x + 0.5, y: cell.y + 0.5, z: cell.z + 0.5 };
        // with an enemy at hand a bramble is what is needed; otherwise something that can go and find one
        const asBramble = targetsInRadius(player, top, T.snareNear, 1).length > 0;
        if (asBramble && live(s, "brambles").length >= T.bramblesPerOwner) {
            s.notify("§eTwo brambles are already growing", system.currentTick, 40);
            return false;
        }
        if (!asBramble && (live(s, "sprouts").length >= T.perOwner || sprouts.size >= T.global)) {
            s.notify("§eNo more sproutlings can be woken just now", system.currentTick, 40);
            return false;
        }
        const a = s.begin("sow", TIME.sowLength);
        s.setPose(Pose.Sow);
        s.setAnchor({ kind: "front", distance: 1.2, side: -0.4, up: 0 });
        a.at(TIME.sowImpact, () => {
            if (!player.isValid) return;
            if (asBramble) {
                const e = spawnProp(dim, BRAMBLE, top, T.brambleLife, vec.rand(-180, 180));
                if (!e) return;
                live(s, "brambles").push(e);
                fx.sound(dim, SND.grow, top, 1, 1);
                fx.particle(dim, FX.life, top);
                return;
            }
            let b;
            try {
                b = dim.getBlock(cell);
            } catch {
                b = undefined;
            }
            const loan = b ? borrowBlock(b) : undefined;
            if (!loan) {
                s.notify("§eThat cannot be brought to life", system.currentTick, 40);
                return;
            }
            let prey: Entity | undefined;
            let nextBite = 0;
            const e = launchDrone(player, SPROUT, { x: mid.x, y: cell.y, z: mid.z }, {
                lifetime: T.sproutLife,
                onTick: (me, age) => {
                    const pos = me.location;
                    if (age % 10 === 0 || (prey && !prey.isValid)) {
                        prey = undefined;
                        let best = T.sproutSense;
                        for (const t of targetsInRadius(player, pos, T.sproutSense, 8)) {
                            const d = vec.distance(t.location, pos);
                            if (d < best) {
                                best = d;
                                prey = t;
                            }
                        }
                    }
                    // nothing to hunt: it keeps close to its maker
                    const goal = prey ? prey.location : player.location;
                    const to = vec.sub(goal, pos);
                    const d = vec.length(to);
                    if (prey && d <= 1.5) {
                        if (age >= nextBite) {
                            nextBite = age + T.biteEvery;
                            if (dealDamage(player, prey, T.bite, { pierce: true })) {
                                hitFx(dim, fx.bodyCenter(prey));
                                fx.sound(dim, SND.bite, pos, 0.8, vec.rand(0.95, 1.15));
                            }
                        }
                        return undefined;
                    }
                    if (!prey && d <= 2.5) return undefined;
                    return vec.add(pos, vec.scale(vec.normalize(to), Math.min(T.sproutSpeed, d)));
                },
            });
            if (!e) {
                returnBlock(loan);
                return;
            }
            sprouts.set(e.id, { entity: e, loan });
            live(s, "sprouts").push(e);
            fx.sound(dim, SND.life, mid, 1, 1);
            fx.particle(dim, FX.life, mid);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 3 - Graft

function patientFor(owner: Player): Entity {
    try {
        for (const hit of owner.getEntitiesFromViewDirection({ maxDistance: vec.rayReach(TUNING.graft.range) })) {
            if (hit.distance > TUNING.graft.range) continue;
            if (isLiving(owner, hit.entity)) return hit.entity;
        }
    } catch {
        /* nobody */
    }
    return owner; // unlike the Mender, the Warden can tend its own master - though less well
}

const graft: AbilityDefinition = {
    id: "graft",
    name: "Graft",
    cooldown: TUNING.graft.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.graft;
        const dim = guardian.dimension;
        const patient = patientFor(player);
        const self = patient.id === player.id;
        const a = s.begin("graft", TIME.graftLength);
        s.setPose(Pose.Graft);
        s.setAnchor(self ? { kind: "front", distance: 0.9, side: 0, up: 0 } : { kind: "entity", target: patient, distance: 1.5 });
        a.at(TIME.graftImpact, () => {
            if (!patient.isValid) return;
            try {
                const h = patient.getComponent("minecraft:health");
                if (!h || !(h.currentValue > 0)) return;
                h.setCurrentValue(Math.min(h.effectiveMax, h.currentValue + (self ? T.selfHeal : T.heal)));
            } catch {
                return;
            }
            const at = fx.bodyCenter(patient);
            fx.sound(dim, SND.heal, at, 1, 1);
            fx.particle(dim, FX.heal, at);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 4 - Thornbloom

interface Ward {
    owner: Player;
    bloom: Entity;
}

/** owner id -> their flower. */
const wards = new Map<string, Ward>();
/** "attacker>victim" -> tick of a reflected blow, so that two flowers never play ping-pong with one hit. */
const reflected = new Map<string, number>();

const bloom: AbilityDefinition = {
    id: "bloom",
    name: "Thornbloom",
    cooldown: TUNING.bloom.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.bloom;
        const dim = guardian.dimension;
        const block = aimedBlock(player, T.reach);
        const at = block
            ? { x: block.location.x + 0.5, y: block.location.y + 1, z: block.location.z + 0.5 }
            : { ...player.location };
        const a = s.begin("bloom", TIME.bloomLength);
        s.setPose(Pose.Bloom);
        s.setAnchor({ kind: "front", distance: 1.1, side: -0.4, up: 0 });
        a.at(TIME.bloomImpact, () => {
            if (!player.isValid) return;
            const old = wards.get(player.id);
            if (old && old.bloom.isValid) removeProp(old.bloom);
            const e = spawnProp(dim, BLOOM, at, T.life, vec.rand(-180, 180));
            if (!e) return;
            wards.set(player.id, { owner: player, bloom: e });
            fx.sound(dim, SND.bloom, at, 1, 1);
            fx.particle(dim, FX.life, at);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

/** Someone was hurt: if they have a flower standing near them, the one who struck feels it too. */
function onHurtAfter(victim: Entity, damage: number, attacker: Entity | undefined): void {
    const w = wards.get(victim.id);
    if (!w) return;
    if (!w.bloom.isValid || !w.owner.isValid) {
        wards.delete(victim.id);
        return;
    }
    if (!attacker || !attacker.isValid || attacker.id === victim.id) return;
    const now = system.currentTick;
    if (now - (reflected.get(`${attacker.id}>${victim.id}`) ?? -100) <= 2) return; // this blow was itself a reflection
    if (w.bloom.dimension.id !== victim.dimension.id || vec.distance(w.bloom.location, victim.location) > TUNING.bloom.ward) return;
    if (!isValidTarget(w.owner, attacker, true)) return;
    reflected.set(`${victim.id}>${attacker.id}`, now);
    if (reflected.size > 64) for (const [k, t] of reflected) if (now - t > 2) reflected.delete(k);
    const at = fx.bodyCenter(attacker);
    if (dealDamage(w.owner, attacker, Math.min(TUNING.bloom.cap, Math.max(1, Math.round(damage))), { pierce: true })) {
        fx.line(victim.dimension, FX.reflect, { x: w.bloom.location.x, y: w.bloom.location.y + 0.6, z: w.bloom.location.z }, at, 0.7, 12);
        fx.sound(victim.dimension, SND.reflect, at, 0.9, vec.rand(0.95, 1.1));
    }
}

// --------------------------------------------------------------------------- U - QUICKENING

/** A creature whose senses have outrun its body. */
interface Quickened {
    entity: Entity;
    until: number;
    /** Its blows land only every second time. */
    lands: boolean;
}

const quickened = new Map<string, Quickened>();

/** Runs inside the damage before-event (read only): every other blow of a quickened creature goes astray. */
function onHurtBefore(ev: EntityHurtBeforeEvent): boolean {
    if (quickened.size === 0) return false;
    const attacker = ev.damageSource.damagingEntity;
    if (!attacker) return false;
    const q = quickened.get(attacker.id);
    if (!q) return false;
    if (system.currentTick >= q.until) {
        quickened.delete(attacker.id);
        return false;
    }
    q.lands = !q.lands;
    if (q.lands) return false;
    ev.cancel = true;
    return true;
}

function quickeningTargets(player: Player): Entity[] {
    const T = TUNING.quickening;
    const first = aimTarget(player, T.range);
    if (!first) return [];
    const out = [first];
    for (const e of targetsInRadius(player, fx.bodyCenter(first), T.spread, T.maxTargets + 2)) {
        if (out.length >= T.maxTargets) break;
        if (e.id !== first.id) out.push(e);
    }
    return out;
}

const quickening: AbilityDefinition = {
    id: "quickening",
    name: "QUICKENING",
    cooldown: TUNING.quickening.cooldown,
    ultimate: true,
    canUse({ player }) {
        return aimTarget(player, TUNING.quickening.range) ? undefined : "§eNo enemy in sight";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.quickening;
        const dim = guardian.dimension;
        const targets = quickeningTargets(player);
        if (targets.length === 0) return false;
        const a = s.begin("quickening", TIME.overloadLength);
        s.setPose(Pose.Overload);
        s.setAnchor({ kind: "entity", target: targets[0], distance: 1.6 });
        fx.sound(dim, SND.overloadVoice, guardian.location, 1, 1);
        a.at(TIME.overloadImpact, () => {
            if (!player.isValid) return;
            const until = system.currentTick + T.duration;
            const list = live<Entity>(s, "quickened");
            for (const t of targets) {
                if (!t.isValid || !isValidTarget(player, t, true)) continue;
                dealDamage(player, t, T.damage, { pierce: true });
                // the mind races; the body cannot follow
                tryEffect(t, "slowness", T.duration, 2);
                tryEffect(t, "weakness", T.duration, 1);
                tryEffect(t, "mining_fatigue", T.duration, 1);
                if (t.typeId === "minecraft:player") tryEffect(t, "nausea", T.duration, 0);
                quickened.set(t.id, { entity: t, until, lands: true });
                if (!list.some((e) => e.id === t.id)) list.push(t);
                const at = fx.bodyCenter(t);
                fx.particle(dim, FX.shockRing, at);
                fx.particle(dim, FX.overload, at);
            }
            s.data.set("quickenedUntil", until);
            fx.sound(dim, SND.overloadHit, fx.bodyCenter(targets[0]), 1, 1);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- definition

startLoans();
framework.onHurtBefore(onHurtBefore);
world.afterEvents.entityHurt.subscribe((ev) => {
    try {
        onHurtAfter(ev.hurtEntity, ev.damage, ev.damageSource.damagingEntity);
    } catch (e) {
        console.warn(`[astral] thornbloom failed: ${e}`);
    }
});
// a sproutling that is gone, for whatever reason, gives its block back
system.runInterval(() => {
    try {
        if (sprouts.size > 0) settleSprouts();
    } catch (e) {
        console.warn(`[astral] sproutling upkeep failed: ${e}`);
    }
}, 5);

export const VernalWarden: GuardianDefinition = {
    id: "astral:vernal_warden",
    number: 5,
    name: "VERNAL WARDEN",
    hudColor: "§a",
    entityType: "astral:vernal_warden",
    poses: { idle: Pose.Idle, summon: Pose.Summon, desummon: Pose.Desummon },
    summonTicks: TIME.summonLength,
    desummonTicks: TIME.desummonLength,
    follow: { back: 1.0, side: 0.8, up: 0.45 },
    sounds: { summon: SND.summon, desummon: SND.desummon, switch: SND.switch, deny: SND.deny, ready: SND.tick },
    basicAttack,
    abilities: [budburst, seed, graft, bloom, quickening],

    onSummon(s) {
        const g = s.entity;
        if (g && g.isValid) fx.sound(g.dimension, SND.name, g.location, 1, 1);
    },

    onDismiss(s) {
        // what it woke goes back to sleep: sproutlings turn back into their blocks at once
        for (const e of live<Entity>(s, "sprouts")) removeProp(e);
        for (const e of live<Entity>(s, "brambles")) removeProp(e);
        const w = wards.get(s.playerId);
        if (w) {
            if (w.bloom.isValid) removeProp(w.bloom);
            wards.delete(s.playerId);
        }
        settleSprouts();
    },

    onTick(s, now) {
        const p = s.player;
        const dim = p.dimension;
        if (now % 10 === 0) fx.particle(dim, FX.ownerAura, p.location);
        const T = TUNING.seed;
        if (now % T.brambleEvery === 0) {
            for (const b of live<Entity>(s, "brambles")) {
                const victims = targetsInRadius(p, b.location, T.brambleRadius, 6);
                for (const t of victims) {
                    dealDamage(p, t, T.brambleDamage, { pierce: true, pin: true });
                    tryEffect(t, "slowness", T.brambleEvery + 6, 4);
                    fx.particle(dim, FX.snare, t.location);
                }
                if (victims.length > 0) fx.sound(dim, SND.snare, b.location, 0.7, vec.rand(0.9, 1.15));
            }
        }
        const until = (s.data.get("quickenedUntil") as number | undefined) ?? 0;
        if (now < until && now % TUNING.quickening.beat === 0) {
            for (const t of live<Entity>(s, "quickened")) {
                const at = fx.bodyCenter(t);
                fx.sound(dim, SND.heartbeat, at, 1, 1);
                fx.particle(dim, FX.overload, at);
                if (t.typeId === "minecraft:player") {
                    try {
                        (t as Player).camera.fade({ fadeColor: { red: 1, green: 0.95, blue: 0.7 }, fadeTime: { fadeInTime: 0.05, holdTime: 0, fadeOutTime: 0.3 } });
                    } catch {
                        /* camera unavailable */
                    }
                }
            }
        } else if (until !== 0 && now >= until) {
            s.data.delete("quickenedUntil");
            s.data.set("quickened", []);
        }
    },

    hudStatus(s, now) {
        const until = (s.data.get("quickenedUntil") as number | undefined) ?? 0;
        if (now < until) return `§aQUICKENED §f${Math.ceil((until - now) / 20)}s`;
        const n = live<Entity>(s, "sprouts").length;
        return n > 0 ? `§a${n} sproutling${n === 1 ? "" : "s"}` : undefined;
    },
};
