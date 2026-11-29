import { Dimension, Entity, MolangVariableMap, Player, Vector3, system } from "@minecraft/server";
import { IGNORED_FAMILIES, PROTECTED_FAMILIES } from "../../config.js";
import {
    AbilityDefinition,
    BasicAttackDefinition,
    BlockRecord,
    GuardianDefinition,
    aimTarget,
    dealDamage,
    fx,
    isValidTarget,
    launchShot,
    ledger,
    targetsInCone,
    targetsInRadius,
    tryEffect,
    vec,
} from "../../framework/index.js";
import { Pose, TIME } from "./poses.js";

/**
 * Guardian No.003 - DAWN MENDER
 *
 * A patient artisan of cracked porcelain and gold seams. What the night broke, the morning puts
 * back: wounds, walls - and, when it must, the very stones around an enemy.
 *
 *   1  Dawn Chorus    - three seconds of hammering blows, then a finisher
 *   2  Mending Touch  - heals another creature (never its own master)
 *   3  As It Was      - blocks destroyed nearby return to their places
 *   4  Homecoming     - the pieces of broken blocks fly home, striking whatever stands in their way
 *   U  KEYSTONE       - the stones around the enemy close into a cage
 */

/** Balance numbers. Damage / healing in half-hearts, times in ticks (20 = 1 s), distances in blocks. */
export const TUNING = {
    basic: { damage: 4, reach: 4.5, interval: 8 },
    chorus: { cooldown: 240, hits: 30, damage: 1, range: 4.8, finisher: 7, finisherKnockback: 1.4 },
    mend: { cooldown: 200, range: 12, heal: 12, regenTicks: 100, regenLevel: 1, friendRadius: 6 },
    rebuild: { cooldown: 300, radius: 10, maxBlocks: 32, flight: 5 },
    recall: { cooldown: 160, radius: 20, fragments: 6, damage: 7, speed: 1.1, hitRadius: 0.9 },
    keystone: { cooldown: 1500, range: 20, spread: 5, maxTargets: 4, damage: 8, lifetime: 160, closeTicks: 8 },
};

const FRAGMENT = "astral:fragment";

const SND = {
    summon: "astral.summon",
    desummon: "astral.desummon",
    switch: "astral.switch",
    deny: "astral.deny",
    tick: "astral.tick",
    swing: "astral.swing",
    hit: "astral.hit",
    barrageVoice: "astral.mnd_barrage_voice",
    barrageEndVoice: "astral.mnd_barrage_end_voice",
    mend: "astral.mnd_mend",
    shatter: "astral.mnd_shatter",
    restore: "astral.mnd_restore",
    rebuildCast: "astral.mnd_rebuild_cast",
    recallThrow: "astral.mnd_recall_throw",
    recallHit: "astral.mnd_recall_hit",
    cageVoice: "astral.mnd_cage_voice",
    cageBuild: "astral.mnd_cage_build",
    cageBreak: "astral.mnd_cage_break",
} as const;

const FX = {
    hitSpark: "astral:mnd_hit_spark",
    hitFlash: "astral:mnd_hit_flash",
    impactSparks: "astral:mnd_impact_sparks",
    shockRing: "astral:mnd_shock_ring",
    ownerAura: "astral:mnd_owner_aura",
    fragment: "astral:mnd_fragment",
    mend: "astral:mnd_mend",
    seam: "astral:mnd_seam",
    dust: "astral:mnd_dust",
} as const;

function chest(g: Entity): Vector3 {
    const l = g.location;
    return { x: l.x, y: l.y + 1.8, z: l.z };
}

function jitter(p: Vector3, r: number): Vector3 {
    return { x: p.x + vec.rand(-r, r), y: p.y + vec.rand(-r, r), z: p.z + vec.rand(-r, r) };
}

function blockCenter(b: Vector3): Vector3 {
    return { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 };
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

function impactFx(dim: Dimension, at: Vector3): void {
    fx.particle(dim, FX.impactSparks, at);
    fx.particle(dim, FX.shockRing, at);
    fx.particle(dim, FX.hitFlash, at);
}

/** A chip of debris that flies from `from` to `to` in `ticks` ticks. */
function chip(dim: Dimension, from: Vector3, to: Vector3, ticks: number): void {
    const d = vec.sub(to, from);
    const len = vec.length(d);
    if (!(len > 0.05)) return;
    const life = Math.max(0.05, ticks / 20);
    const n = vec.normalize(d);
    const vars = new MolangVariableMap();
    vars.setFloat("variable.dx", n.x); // plain floats: the simplest thing a particle can read
    vars.setFloat("variable.dy", n.y);
    vars.setFloat("variable.dz", n.z);
    vars.setFloat("variable.speed", len / life);
    vars.setFloat("variable.life", life);
    fx.particle(dim, FX.fragment, from, vars);
}

/** Debris converging on a block position from where its pieces lie (or from thin air around it). */
function gather(dim: Dimension, sources: Vector3[], to: Vector3, ticks: number): void {
    const target = blockCenter(to);
    const n = 4;
    for (let i = 0; i < n; i++) {
        const src = sources.length > 0
            ? jitter(sources[i % sources.length], 0.25)
            : { x: target.x + vec.rand(-2, 2), y: target.y + vec.rand(-0.5, 1.5), z: target.z + vec.rand(-2, 2) };
        chip(dim, src, jitter(target, 0.2), ticks);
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
        fx.sound(dim, SND.swing, guardian.location, 0.8, vec.rand(1.1, 1.3));
        a.at(TIME.attackImpact, () => {
            if (!target || !target.isValid || !guardian.isValid || !player.isValid) return;
            if (vec.distance(target.location, guardian.location) > T.reach + 1.5) return;
            const dir = vec.sub(target.location, player.location);
            if (dealDamage(player, target, T.damage, { pierce: true, knockback: { dir, h: 0.3, v: 0.08 } })) {
                const at = fx.bodyCenter(target);
                hitFx(dim, at);
                fx.sound(dim, SND.hit, at, 0.9, vec.rand(1.1, 1.25));
            }
        });
        a.onEnd(() => s.resetStance());
    },
};

// --------------------------------------------------------------------------- 1 - Dawn Chorus

const chorus: AbilityDefinition = {
    id: "chorus",
    name: "Dawn Chorus",
    cooldown: TUNING.chorus.cooldown,
    activate({ session: s, player, guardian }) {
        const T = TUNING.chorus;
        const dim = guardian.dimension;
        const finisherAt = T.hits * TIME.barrageBeat;
        const a = s.begin("chorus", finisherAt + TIME.barrageEndLength);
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
            if (targets.length > 0) fx.sound(dim, SND.hit, fx.bodyCenter(targets[0]), 0.7, 1.1 + i * 0.012);
            else if (i % 2 === 0) fx.sound(dim, SND.swing, chest(guardian), 0.45, 1.3 + (i % 4) * 0.05);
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
            fx.sound(dim, SND.hit, at, 1, 0.8);
            if (targets.length > 0) fx.sound(dim, SND.shatter, at, 0.7, 1.1); // the last blow lands like a mallet on tile
            else fx.particle(dim, FX.shockRing, at);
        });
        a.onEnd((reason) => {
            if (reason === "cancel" && guardian.isValid) fx.stopSoundNear(dim, guardian.location, 40, SND.barrageVoice);
            s.resetStance();
        });
        return true;
    },
};

// --------------------------------------------------------------------------- 2 - Mending Touch

interface Vital {
    current: number;
    max: number;
}

function vital(e: Entity): Vital | undefined {
    try {
        const h = e.getComponent("minecraft:health");
        if (!h || !(h.currentValue > 0)) return undefined;
        return { current: h.currentValue, max: h.effectiveMax };
    } catch {
        return undefined;
    }
}

function hasFamily(e: Entity, families: string[]): boolean {
    try {
        const fam = e.getComponent("minecraft:type_family");
        return !!fam && families.some((f) => fam.hasTypeFamily(f));
    } catch {
        return false;
    }
}

/** Anything alive that is not the owner, a guardian or a prop. */
function isPatient(owner: Player, e: Entity): boolean {
    return e.isValid && e.id !== owner.id && !hasFamily(e, IGNORED_FAMILIES) && !!vital(e);
}

function isFriend(e: Entity): boolean {
    try {
        return e.typeId === "minecraft:player" || e.hasComponent("minecraft:is_tamed") || hasFamily(e, PROTECTED_FAMILIES);
    } catch {
        return false;
    }
}

/**
 * Who Mending Touch would heal: the creature the owner looks at - friend or foe - or else the most
 * badly hurt friend close by. Never the owner: the Mender cannot mend its own master.
 */
function patientFor(owner: Player): Entity | undefined {
    const T = TUNING.mend;
    try {
        for (const hit of owner.getEntitiesFromViewDirection({ maxDistance: vec.rayReach(T.range) })) {
            if (hit.distance > T.range) continue;
            if (isPatient(owner, hit.entity)) return hit.entity;
        }
    } catch {
        /* fall through */
    }
    let best: Entity | undefined;
    let worst = 0.999;
    try {
        for (const e of owner.dimension.getEntities({ location: owner.location, maxDistance: T.friendRadius })) {
            if (!isPatient(owner, e) || !isFriend(e)) continue;
            const v = vital(e);
            if (!v) continue;
            const ratio = v.current / Math.max(1, v.max);
            if (ratio < worst) {
                worst = ratio;
                best = e;
            }
        }
    } catch {
        /* nothing */
    }
    return best;
}

const mend: AbilityDefinition = {
    id: "mend",
    name: "Mending Touch",
    cooldown: TUNING.mend.cooldown,
    canUse({ player }) {
        return patientFor(player) ? undefined : "§eNo one here to mend §7(it cannot mend you)";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.mend;
        const dim = guardian.dimension;
        const patient = patientFor(player);
        if (!patient) return false;
        const a = s.begin("mend", TIME.mendLength);
        s.setPose(Pose.Mend);
        s.setAnchor({ kind: "entity", target: patient, distance: 1.5 });
        a.at(TIME.mendImpact, () => {
            if (!patient.isValid || patient.id === player.id) return;
            const at = fx.bodyCenter(patient);
            try {
                const h = patient.getComponent("minecraft:health");
                if (!h || !(h.currentValue > 0)) return;
                // set directly: a healing potion would harm the undead
                h.setCurrentValue(Math.min(h.effectiveMax, h.currentValue + T.heal));
            } catch {
                return;
            }
            try {
                patient.addEffect("regeneration", T.regenTicks, { amplifier: T.regenLevel, showParticles: false });
            } catch {
                /* not every creature accepts effects */
            }
            fx.sound(dim, SND.mend, at, 1, 1);
            fx.particle(dim, FX.mend, at);
            fx.particle(dim, FX.seam, at);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 3 - As It Was

const rebuild: AbilityDefinition = {
    id: "rebuild",
    name: "As It Was",
    cooldown: TUNING.rebuild.cooldown,
    canUse({ player }) {
        const T = TUNING.rebuild;
        return ledger.nearby(player.dimension, player.location, T.radius, 1).length > 0 ? undefined : "§eNothing broken nearby";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.rebuild;
        const dim = guardian.dimension;
        const queue = ledger.nearby(dim, player.location, T.radius, T.maxBlocks);
        if (queue.length === 0) return false;
        const a = s.begin("rebuild", TIME.rebuildLength);
        s.setPose(Pose.Rebuild);
        s.setAnchor({ kind: "front", distance: 1.4, side: 0, up: 0 }); // feet on the ground: the palm must reach it
        fx.sound(dim, SND.rebuildCast, guardian.location, 1, 1);

        // the pieces set off one after another, and each block is whole again `flight` ticks later
        const window = Math.max(1, TIME.rebuildLength - TIME.rebuildStart - T.flight - 4);
        const perTick = Math.max(1, Math.ceil(queue.length / window));
        let restored = 0;
        let unpaid = 0;
        let last = TIME.rebuildStart;
        queue.forEach((rec, i) => {
            const depart = TIME.rebuildStart + Math.floor(i / perTick);
            last = depart + T.flight;
            a.at(depart, () => {
                const sources = ledger.preview(rec, player.isValid ? player : undefined);
                if (sources) gather(dim, sources, rec.location, T.flight);
            });
            a.at(depart + T.flight, () => {
                const sources = ledger.restore(rec, player.isValid ? player : undefined);
                if (!sources) {
                    unpaid++;
                    return;
                }
                restored++;
                const at = blockCenter(rec.location);
                fx.particle(dim, FX.seam, at);
                if (restored % 2 === 1) fx.sound(dim, SND.restore, at, 0.8, vec.rand(0.92, 1.12));
            });
        });
        a.at(Math.min(TIME.rebuildLength - 1, last + 1), () => {
            const t = system.currentTick;
            if (restored > 0 && unpaid === 0) s.notify(`§a${restored} block${restored === 1 ? "" : "s"} restored`, t, 40);
            else if (restored > 0) s.notify(`§a${restored} restored §7- ${unpaid} missing their pieces`, t, 50);
            else s.notify("§eThe pieces are missing", t, 40);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- 4 - Homecoming

/** Broken blocks around the owner, the ones the owner faces first. */
function recallable(player: Player): BlockRecord[] {
    const T = TUNING.recall;
    const eye = player.getHeadLocation();
    const dir = viewDir(player);
    const list = ledger.nearby(player.dimension, player.location, T.radius, 48);
    const facing = (r: BlockRecord): number => vec.dot(dir, vec.normalize(vec.sub(blockCenter(r.location), eye)));
    return list.sort((x, y) => facing(y) - facing(x));
}

const recall: AbilityDefinition = {
    id: "recall",
    name: "Homecoming",
    cooldown: TUNING.recall.cooldown,
    canUse({ player }) {
        const T = TUNING.recall;
        return ledger.nearby(player.dimension, player.location, T.radius, 1).length > 0 ? undefined : "§eNothing broken nearby";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.recall;
        const dim = guardian.dimension;
        if (recallable(player).length === 0) return false;
        const a = s.begin("recall", TIME.recallLength);
        s.setPose(Pose.Recall);
        s.setAnchor({ kind: "front", distance: 1.3, side: 0.6, up: 0.05, aim: true });

        a.at(TIME.recallRelease, () => {
            if (!guardian.isValid || !player.isValid) return;
            let sent = 0;
            for (const rec of recallable(player)) {
                if (sent >= T.fragments) break;
                const sources = ledger.claim(rec, player);
                if (!sources) continue;
                sent++;
                const home = blockCenter(rec.location);
                // the pieces fly from where they lie; a block that left none is drawn out of the owner's hand
                const from = sources.length > 0 ? { ...sources[0] } : vec.add(player.getHeadLocation(), vec.scale(viewDir(player), 0.8));
                const path = vec.sub(home, from);
                const len = vec.length(path);
                const arrive = (): void => {
                    if (ledger.place(rec)) {
                        fx.particle(dim, FX.seam, home);
                        fx.sound(dim, SND.restore, home, 0.9, vec.rand(0.92, 1.12));
                    }
                };
                if (len < 1.2) {
                    arrive();
                    continue;
                }
                const dir = vec.normalize(path);
                const shot = launchShot(player, FRAGMENT, from, vec.scale(dir, T.speed), {
                    lifetime: Math.max(1, Math.ceil(len / T.speed)),
                    radius: T.hitRadius,
                    pierce: true,
                    ignoreBlocks: true,
                    onHit: (target, at) => {
                        if (!player.isValid) return;
                        dealDamage(player, target, T.damage, { pierce: true, knockback: { dir, h: 0.7, v: 0.2 } });
                        hitFx(dim, at);
                        fx.sound(dim, SND.recallHit, at, 0.9, vec.rand(0.95, 1.1));
                    },
                    onExpire: arrive,
                });
                if (!shot) arrive(); // could not be shown in flight: the block still comes home
            }
            if (sent > 0) fx.sound(dim, SND.recallThrow, guardian.location, 1, 1);
            else s.notify("§eThe pieces are missing", system.currentTick, 40);
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- U - KEYSTONE

function eyeHeight(e: Entity): number {
    try {
        return e.getHeadLocation().y - e.location.y;
    } catch {
        return 1.6;
    }
}

/** The shell of cage cells around a creature, in layers from the floor up. Empty: too big to hold. */
function cageLayers(e: Entity): Vector3[][] {
    const h = eyeHeight(e) > 1.85 ? 3 : 2;
    if (eyeHeight(e) > 2.9) return [];
    const x = Math.floor(e.location.x);
    const y = Math.floor(e.location.y + 0.01);
    const z = Math.floor(e.location.z);
    const layers: Vector3[][] = [];
    for (let dy = -1; dy <= h; dy++) {
        const layer: Vector3[] = [];
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const inside = dx === 0 && dz === 0 && dy >= 0 && dy < h;
                if (!inside) layer.push({ x: x + dx, y: y + dy, z: z + dz });
            }
        }
        layers.push(layer);
    }
    return layers;
}

/** Cells a bystander's body occupies (so that no stone closes inside a player who is not a target). */
function bodyCells(dim: Dimension, around: Vector3, targets: Entity[]): Set<string> {
    const out = new Set<string>();
    try {
        for (const p of dim.getPlayers({ location: around, maxDistance: 12 })) {
            if (targets.some((t) => t.id === p.id)) continue;
            const l = p.location;
            for (let dy = 0; dy <= 1; dy++) out.add(`${Math.floor(l.x)}|${Math.floor(l.y + 0.01) + dy}|${Math.floor(l.z)}`);
        }
    } catch {
        /* nobody */
    }
    return out;
}

function keystoneTargets(player: Player): Entity[] {
    const T = TUNING.keystone;
    const first = aimTarget(player, T.range);
    if (!first) return [];
    const out = [first];
    for (const e of targetsInRadius(player, fx.bodyCenter(first), T.spread, T.maxTargets + 2)) {
        if (out.length >= T.maxTargets) break;
        if (e.id !== first.id) out.push(e);
    }
    return out;
}

const keystone: AbilityDefinition = {
    id: "keystone",
    name: "KEYSTONE",
    cooldown: TUNING.keystone.cooldown,
    ultimate: true,
    canUse({ player }) {
        return aimTarget(player, TUNING.keystone.range) ? undefined : "§eNo enemy in sight";
    },
    activate({ session: s, player, guardian }) {
        const T = TUNING.keystone;
        const dim = guardian.dimension;
        const targets = keystoneTargets(player);
        if (targets.length === 0) return false;
        const a = s.begin("keystone", TIME.keystoneLength);
        s.setPose(Pose.Keystone);
        s.setAnchor({ kind: "follow", offset: { back: 0.8, side: 0, up: 1.0 } });
        fx.sound(dim, SND.cageVoice, guardian.location, 1, 1);

        const caged: Entity[] = [];
        a.at(TIME.keystoneImpact, () => {
            if (!player.isValid) return;
            const avoid = bodyCells(dim, player.location, targets);
            for (const t of targets) {
                if (!t.isValid || !isValidTarget(player, t, true)) continue;
                const layers = cageLayers(t);
                if (layers.length === 0) continue; // too big to hold: it still takes the blow below
                // stand it squarely in its cell so that the shell fits
                const cell = { x: Math.floor(t.location.x) + 0.5, y: t.location.y, z: Math.floor(t.location.z) + 0.5 };
                try {
                    t.teleport(cell, { keepVelocity: false });
                    t.clearVelocity();
                } catch {
                    /* held by something else (stopped time): the cage is built where it stands */
                }
                const mid = fx.bodyCenter(t);
                const cage = ledger.newCage((cells, d) => {
                    fx.sound(d, SND.cageBreak, mid, 1, 1);
                    for (const c of cells.slice(0, 24)) fx.particle(d, FX.dust, blockCenter(c));
                });
                fx.sound(dim, SND.cageBuild, mid, 1, 1);
                const step = Math.max(1, Math.floor(T.closeTicks / layers.length));
                layers.forEach((layer, i) => {
                    a.at(TIME.keystoneImpact + i * step, () => {
                        const free = layer.filter((c) => !avoid.has(`${c.x}|${c.y}|${c.z}`));
                        const placed = ledger.buildCage(dim, free, T.lifetime - i * step, cage);
                        for (const c of placed) {
                            const to = blockCenter(c);
                            const from = { x: to.x + vec.rand(-3, 3), y: to.y - 0.5 + vec.rand(-1.5, 0.5), z: to.z + vec.rand(-3, 3) };
                            if (i % 2 === 0 || vec.rand(0, 1) < 0.5) chip(dim, from, to, 3);
                        }
                    });
                });
                caged.push(t);
            }
        });
        a.at(TIME.keystoneImpact + T.closeTicks, () => {
            if (!player.isValid) return;
            for (const t of targets) {
                if (!t.isValid) continue;
                dealDamage(player, t, T.damage, { pierce: true });
                tryEffect(t, "slowness", 60, 3);
                const at = fx.bodyCenter(t);
                fx.particle(dim, FX.shockRing, at);
                fx.particle(dim, FX.seam, { x: at.x, y: at.y + 1.2, z: at.z });
            }
        });
        a.onEnd(() => s.resetStance());
        return true;
    },
};

// --------------------------------------------------------------------------- definition

ledger.start(); // remember what breaks from the moment the script loads

export const DawnMender: GuardianDefinition = {
    id: "astral:dawn_mender",
    number: 3,
    name: "DAWN MENDER",
    hudColor: "§c",
    entityType: "astral:dawn_mender",
    poses: { idle: Pose.Idle, summon: Pose.Summon, desummon: Pose.Desummon },
    summonTicks: TIME.summonLength,
    desummonTicks: TIME.desummonLength,
    follow: { back: 1.0, side: 0.75, up: 0.4 },
    sounds: { summon: SND.summon, desummon: SND.desummon, switch: SND.switch, deny: SND.deny, ready: SND.tick },
    basicAttack,
    abilities: [chorus, mend, rebuild, recall, keystone],

    onTick(s, now) {
        if (now % 10 !== 0) return;
        const p = s.player;
        fx.particle(p.dimension, FX.ownerAura, p.location);
    },
};
