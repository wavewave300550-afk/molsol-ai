import {
    Dimension,
    Entity,
    EntityDamageCause,
    EntityHurtBeforeEvent,
    ExplosionBeforeEvent,
    GameMode,
    InputPermissionCategory,
    Player,
    Vector2,
    Vector3,
    system,
    world,
} from "@minecraft/server";
import { CONFIG, DP, GUARDIAN_FAMILY } from "../config.js";
import { bodyCenter, molang, particle, sound, soundTo, stopSound } from "./fx.js";
import { length } from "./math.js";

/**
 * Time-freeze service: the engine behind any "time stop" ability.
 *
 * A zone follows its caster. Everything inside it that is not exempt is pinned in place:
 *   - mobs and loose entities (projectiles, items, falling blocks ...) are held at their position and
 *     their velocity is stored and handed back when time resumes;
 *   - other players lose movement and camera input (only when PvP is enabled);
 *   - frozen attackers cannot hurt anyone, and damage dealt *to* something frozen is banked and
 *     lands in one blow - with all its knockback - the moment time resumes;
 *   - projectiles fired into stopped time fly a few ticks and then hang in the air.
 * Block updates (redstone, liquids, crops) are outside what scripts can pause.
 */

export interface FreezeEffects {
    startSound?: string;
    ambienceSound?: string;
    /** Length of the ambience clip in ticks (it is replayed while the zone lasts). */
    ambienceTicks?: number;
    endSound?: string;
    waveParticle?: string;
    motesParticle?: string;
    resumeParticle?: string;
    /** Shown above frozen mobs once a second. */
    markParticle?: string;
    /** Shown where a banked hit landed. */
    hitParticle?: string;
    /** Fog definition pushed onto players inside the zone. */
    fog?: string;
    /** Colour of the screen flash when a player enters stopped time (default: pale violet). */
    flash?: { red: number; green: number; blue: number };
    /** Spoken line played at the caster when time resumes on schedule. */
    endVoice?: string;
}

export interface FreezeOptions {
    radius: number;
    /** Duration in ticks. */
    duration: number;
    /** Entities that keep moving (the caster is always exempt). */
    exempt: Entity[];
    effects: FreezeEffects;
    affectPlayers: boolean;
    excludeTypes: string[];
    maxEntities: number;
    /** Called once when the zone ends for any reason. */
    onEnd?: () => void;
}

export interface FreezeZone {
    readonly id: string;
    readonly caster: Player;
    readonly dimension: Dimension;
    readonly startTick: number;
    endTick: number;
    readonly opts: FreezeOptions;
}

interface ZoneState extends FreezeZone {
    exempt: Set<string>;
    fogged: Set<string>;
    nextAmbience: number;
    ended: boolean;
}

interface Frozen {
    entity: Entity;
    id: string;
    kind: "player" | "mob" | "other";
    holders: Set<string>;
    holdFrom: number;
    captured: boolean;
    loc: Vector3;
    rot: Vector2;
    vel: Vector3;
    rider: boolean;
    /** Was at rest when captured (item on the ground, arrow stuck in a block): only pinned if something moves it. */
    resting: boolean;
    slowed: boolean;
    damage: number;
    damageBy: Player | undefined;
    kbX: number;
    kbZ: number;
    kbY: number;
    lastHitFx: number;
    hitParticle: string | undefined;
}

const FOG_TAG = "astral_ts";
const PROJECTILE_GRACE = 5;

export class FreezeService {
    private readonly zones = new Map<string, ZoneState>();
    private readonly frozen = new Map<string, Frozen>();

    get activeZones(): number {
        return this.zones.size;
    }

    zoneOf(casterId: string): FreezeZone | undefined {
        return this.zones.get(casterId);
    }

    /** Ticks left on a caster's zone (0 when none). */
    remaining(casterId: string, now: number): number {
        const z = this.zones.get(casterId);
        return z ? Math.max(0, z.endTick - now) : 0;
    }

    isFrozenId(id: string): boolean {
        const r = this.frozen.get(id);
        return !!r && r.captured;
    }

    isFrozen(e: Entity): boolean {
        return this.isFrozenId(e.id);
    }

    // ---------------------------------------------------------------- zones

    start(caster: Player, opts: FreezeOptions, now: number): FreezeZone | undefined {
        if (this.zones.has(caster.id) || !caster.isValid) return undefined;
        const zone: ZoneState = {
            id: caster.id,
            caster,
            dimension: caster.dimension,
            startTick: now,
            endTick: now + Math.max(1, Math.floor(opts.duration)),
            opts,
            exempt: new Set<string>([caster.id]),
            fogged: new Set<string>(),
            nextAmbience: now,
            ended: false,
        };
        for (const e of opts.exempt) {
            if (e.isValid) zone.exempt.add(e.id);
        }
        this.zones.set(zone.id, zone);
        // A caster is never held by someone else's zone while their own is running.
        const self = this.frozen.get(caster.id);
        if (self) this.release(self, now);

        const fxs = opts.effects;
        const center = caster.location;
        const vars = { radius: opts.radius, life: opts.duration / 20 };
        if (fxs.waveParticle) {
            particle(zone.dimension, fxs.waveParticle, center, molang(vars));
            particle(zone.dimension, fxs.waveParticle, { x: center.x, y: center.y + 1.4, z: center.z }, molang(vars));
        }
        if (fxs.motesParticle) particle(zone.dimension, fxs.motesParticle, center, molang(vars));
        if (fxs.startSound) sound(zone.dimension, fxs.startSound, center, 1, 1);
        this.scan(zone, now, true);
        return zone;
    }

    /** End a caster's zone (no-op when there is none). */
    end(casterId: string, now: number, early = false): void {
        const zone = this.zones.get(casterId);
        if (!zone || zone.ended) return;
        zone.ended = true;
        this.zones.delete(casterId);
        const fxs = zone.opts.effects;
        for (const rec of [...this.frozen.values()]) {
            if (!rec.holders.delete(zone.id)) continue;
            if (rec.holders.size === 0) this.release(rec, now);
        }
        const players = safePlayers();
        for (const p of players) {
            if (!zone.fogged.has(p.id)) continue;
            if (fxs.fog) runQuiet(p, `fog @s remove ${FOG_TAG}`);
            if (fxs.ambienceSound) stopSound(p, fxs.ambienceSound); // the bed never outlives the stop
        }
        if (zone.caster.isValid) {
            const center = zone.caster.location;
            const dim = zone.caster.dimension;
            if (fxs.resumeParticle) particle(dim, fxs.resumeParticle, center, molang({ radius: zone.opts.radius, life: 0.45 }));
            if (fxs.endSound) sound(dim, fxs.endSound, center, 1, 1);
            if (fxs.endVoice && !early) sound(dim, fxs.endVoice, center, 1, 1);
        }
        try {
            zone.opts.onEnd?.();
        } catch (e) {
            console.warn(`[astral] freeze onEnd failed: ${e}`);
        }
    }

    endAll(now: number): void {
        for (const id of [...this.zones.keys()]) this.end(id, now, true);
    }

    // ---------------------------------------------------------------- per tick

    tick(now: number): void {
        if (this.zones.size === 0 && this.frozen.size === 0) return;
        for (const zone of [...this.zones.values()]) {
            const c = zone.caster;
            if (!c.isValid || c.dimension.id !== zone.dimension.id) {
                this.end(zone.id, now, true);
                continue;
            }
            if (now >= zone.endTick) {
                this.end(zone.id, now, false);
                continue;
            }
            const age = now - zone.startTick;
            if (age > 0 && age % 2 === 0) this.scan(zone, now, false);
            if (age > 0 && age % 20 === 0) this.marks(zone);
        }
        for (const rec of [...this.frozen.values()]) this.hold(rec, now);
    }

    private scan(zone: ZoneState, now: number, first: boolean): void {
        const opts = zone.opts;
        const center = zone.caster.location;
        let found: Entity[];
        try {
            found = zone.dimension.getEntities({
                location: center,
                maxDistance: opts.radius,
                excludeTypes: opts.excludeTypes,
                excludeFamilies: [GUARDIAN_FAMILY],
                closest: opts.maxEntities + 16,
            });
        } catch {
            return;
        }
        const pvp = pvpEnabled();
        let held = 0;
        for (const rec of this.frozen.values()) if (rec.holders.has(zone.id)) held++;
        for (const e of found) {
            const isPlayer = e.typeId === "minecraft:player";
            if (isPlayer) this.atmosphere(zone, e as Player, now);
            if (zone.exempt.has(e.id)) continue;
            const existing = this.frozen.get(e.id);
            if (existing) {
                if (!existing.holders.has(zone.id)) {
                    existing.holders.add(zone.id);
                    held++;
                }
                continue;
            }
            if (held >= opts.maxEntities) continue;
            let kind: Frozen["kind"] = "other";
            if (isPlayer) {
                if (!opts.affectPlayers || !pvp) continue;
                if (this.zones.has(e.id)) continue; // another time-stopper keeps moving
                let mode: GameMode | undefined;
                try {
                    mode = (e as Player).getGameMode();
                } catch {
                    mode = undefined;
                }
                if (mode === GameMode.Creative || mode === GameMode.Spectator) continue;
                kind = "player";
            } else if (e.hasComponent("minecraft:health") && !isProjectile(e)) {
                kind = "mob"; // (a thrown thing stays a thing, whatever components the engine gives it)
            }
            let holdFrom = now;
            if (!first && kind === "other" && isProjectile(e)) holdFrom = now + PROJECTILE_GRACE;
            const loc = e.location;
            this.frozen.set(e.id, {
                entity: e,
                id: e.id,
                kind,
                holders: new Set<string>([zone.id]),
                holdFrom,
                captured: false,
                loc: { x: loc.x, y: loc.y, z: loc.z },
                rot: { x: 0, y: 0 },
                vel: { x: 0, y: 0, z: 0 },
                rider: false,
                resting: false,
                slowed: false,
                damage: 0,
                damageBy: undefined,
                kbX: 0,
                kbZ: 0,
                kbY: 0,
                lastHitFx: -100,
                hitParticle: opts.effects.hitParticle,
            });
            held++;
        }
        // ambience bed, replayed for as long as the zone lasts
        const amb = opts.effects.ambienceSound;
        if (amb && now >= zone.nextAmbience) {
            zone.nextAmbience = now + Math.max(20, opts.effects.ambienceTicks ?? 100);
            if (zone.endTick - now > 10) {
                for (const p of safePlayers()) if (zone.fogged.has(p.id)) soundTo(p, amb, 1, 1);
            }
        }
    }

    /** First time a player is inside the zone: dusk fog, a flash, the ambience bed. */
    private atmosphere(zone: ZoneState, p: Player, now: number): void {
        if (zone.fogged.has(p.id)) return;
        zone.fogged.add(p.id);
        const fxs = zone.opts.effects;
        if (fxs.fog) runQuiet(p, `fog @s push ${fxs.fog} ${FOG_TAG}`);
        try {
            p.camera.fade({
                fadeColor: fxs.flash ?? { red: 0.82, green: 0.78, blue: 1.0 },
                fadeTime: { fadeInTime: 0.05, holdTime: 0.05, fadeOutTime: 0.45 },
            });
        } catch {
            /* camera unavailable */
        }
        if (fxs.ambienceSound && now > zone.startTick) soundTo(p, fxs.ambienceSound, 1, 1);
    }

    private marks(zone: ZoneState): void {
        const id = zone.opts.effects.markParticle;
        if (!id) return;
        let n = 0;
        for (const rec of this.frozen.values()) {
            if (rec.kind !== "mob" || !rec.captured || !rec.holders.has(zone.id) || !rec.entity.isValid) continue;
            let top = rec.loc.y + 1.2;
            try {
                top = rec.entity.getHeadLocation().y + 0.55;
            } catch {
                /* keep the estimate */
            }
            particle(zone.dimension, id, { x: rec.loc.x, y: top, z: rec.loc.z });
            if (++n >= 24) break;
        }
    }

    private hold(rec: Frozen, now: number): void {
        const e = rec.entity;
        if (!e.isValid) {
            this.frozen.delete(rec.id);
            return;
        }
        if (now < rec.holdFrom) return;
        try {
            if (!rec.captured) this.capture(rec, now);
            if (rec.resting) {
                // leave things that were lying still alone unless something has pushed them
                const l = e.location;
                if (Math.abs(l.x - rec.loc.x) + Math.abs(l.y - rec.loc.y) + Math.abs(l.z - rec.loc.z) < 0.02) return;
            }
            if (!rec.rider) e.teleport(rec.loc, { rotation: rec.rot, keepVelocity: false, checkForBlocks: false });
            if (rec.kind !== "player") e.clearVelocity();
        } catch {
            /* in an unloaded chunk this tick - try again next tick */
        }
    }

    private capture(rec: Frozen, now: number): void {
        const e = rec.entity;
        const loc = e.location;
        rec.loc = { x: loc.x, y: loc.y, z: loc.z };
        rec.rot = e.getRotation();
        rec.vel = e.getVelocity();
        rec.rider = e.hasComponent("minecraft:riding");
        rec.resting = rec.kind === "other" && length(rec.vel) < 0.01;
        rec.captured = true;
        if (rec.kind === "player") {
            lockInput(e as Player, true);
        } else if (rec.kind === "mob") {
            let longest = 20;
            for (const zid of rec.holders) {
                const z = this.zones.get(zid);
                if (z) longest = Math.max(longest, z.endTick - now);
            }
            try {
                if (!e.getEffect("slowness")) {
                    e.addEffect("slowness", longest + 5, { amplifier: 255, showParticles: false });
                    rec.slowed = true;
                }
            } catch {
                /* not every entity accepts effects */
            }
        }
    }

    private release(rec: Frozen, _now: number): void {
        this.frozen.delete(rec.id);
        const e = rec.entity;
        if (!e.isValid) return;
        if (!rec.captured) return;
        if (rec.kind === "player") {
            lockInput(e as Player, false);
        } else {
            try {
                e.clearVelocity();
                if (length(rec.vel) > 0.01) e.applyImpulse(rec.vel);
            } catch {
                /* cannot be pushed */
            }
            if (rec.slowed) {
                try {
                    e.removeEffect("slowness");
                } catch {
                    /* already gone */
                }
            }
        }
        if (rec.damage > 0) {
            const by = rec.damageBy && rec.damageBy.isValid ? rec.damageBy : undefined;
            try {
                e.applyDamage(rec.damage, by ? { cause: EntityDamageCause.entityAttack, damagingEntity: by } : { cause: EntityDamageCause.magic });
            } catch {
                /* died or left in the meantime */
            }
        }
        const kb = Math.hypot(rec.kbX, rec.kbZ);
        if ((kb > 0.01 || rec.kbY > 0.01) && e.isValid) {
            try {
                e.applyKnockback({ x: rec.kbX, z: rec.kbZ }, Math.min(1.2, rec.kbY));
            } catch {
                /* cannot be knocked back */
            }
        }
    }

    // ---------------------------------------------------------------- banked damage

    /** Bank damage (and optional knockback) on a frozen entity. Returns false if it is not frozen. */
    storeDamage(target: Entity, amount: number, by: Player | undefined,
                knockback?: { x: number; z: number; y: number }): boolean {
        const rec = this.frozen.get(target.id);
        if (!rec || !rec.captured) return false;
        rec.damage += Math.max(0, amount);
        if (by) rec.damageBy = by;
        if (knockback) {
            rec.kbX = clampAbs(rec.kbX + knockback.x, 3);
            rec.kbZ = clampAbs(rec.kbZ + knockback.z, 3);
            rec.kbY = Math.max(rec.kbY, knockback.y);
        }
        this.hitFx(rec);
        return true;
    }

    private hitFx(rec: Frozen): void {
        const now = system.currentTick;
        if (!rec.hitParticle || now - rec.lastHitFx < 3) return;
        rec.lastHitFx = now;
        const id = rec.hitParticle;
        const e = rec.entity;
        // may be reached from a before-event, where the world is read-only: defer the particle
        system.run(() => {
            if (e.isValid) particle(e.dimension, id, bodyCenter(e));
        });
    }

    // ---------------------------------------------------------------- event hooks

    /** Returns true when the event was consumed (cancelled). */
    onHurtBefore(ev: EntityHurtBeforeEvent): boolean {
        if (this.frozen.size === 0) return false;
        const rec = this.frozen.get(ev.hurtEntity.id);
        const src = ev.damageSource.damagingEntity;
        if (rec && rec.captured) {
            ev.cancel = true;
            rec.damage += Math.max(0, ev.damage);
            if (src && src.typeId === "minecraft:player") rec.damageBy = src as Player;
            this.hitFx(rec);
            return true;
        }
        if (src && this.isFrozenId(src.id)) {
            ev.cancel = true;
            return true;
        }
        const proj = ev.damageSource.damagingProjectile;
        if (proj && this.isFrozenId(proj.id)) {
            ev.cancel = true;
            return true;
        }
        return false;
    }

    onExplosionBefore(ev: ExplosionBeforeEvent): void {
        if (this.frozen.size === 0) return;
        const src = ev.source;
        if (src && this.isFrozenId(src.id)) ev.cancel = true;
    }

    /** Undo anything this service left on a player (called when they join or respawn). */
    restorePlayer(p: Player): void {
        if (this.isFrozenId(p.id)) return;
        try {
            if (p.getDynamicProperty(DP.locked)) lockInput(p, false);
        } catch {
            /* ignore */
        }
        runQuiet(p, `fog @s remove ${FOG_TAG}`);
    }
}

/** Real projectiles, and script-driven shots (family `astral_projectile`). */
function isProjectile(e: Entity): boolean {
    try {
        if (e.hasComponent("minecraft:projectile")) return true;
        return !!e.getComponent("minecraft:type_family")?.hasTypeFamily("astral_projectile");
    } catch {
        return false;
    }
}

function clampAbs(v: number, max: number): number {
    return v > max ? max : v < -max ? -max : v;
}

function lockInput(p: Player, locked: boolean): void {
    try {
        p.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, !locked);
        p.inputPermissions.setPermissionCategory(InputPermissionCategory.Camera, !locked);
        p.setDynamicProperty(DP.locked, locked ? true : undefined);
    } catch (e) {
        if (CONFIG.debug) console.warn(`[astral] input lock failed: ${e}`);
    }
}

function runQuiet(p: Player, command: string): void {
    try {
        p.runCommand(command);
    } catch {
        /* the command simply had nothing to do */
    }
}

function safePlayers(): Player[] {
    try {
        return world.getAllPlayers();
    } catch {
        return [];
    }
}

export function pvpEnabled(): boolean {
    if (CONFIG.pvp !== "gamerule") return CONFIG.pvp;
    try {
        return world.gameRules.pvp;
    } catch {
        return false;
    }
}

export const freeze = new FreezeService();
