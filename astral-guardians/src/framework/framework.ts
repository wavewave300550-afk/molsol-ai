import {
    ButtonState,
    CommandPermissionLevel,
    CustomCommandParamType,
    CustomCommandStatus,
    Entity,
    EntityHurtBeforeEvent,
    EntitySwingSource,
    EquipmentSlot,
    InputButton,
    ItemStack,
    Player,
    system,
    world,
} from "@minecraft/server";
import { CONFIG, DP, GUARDIAN_FAMILY, PROP_FAMILY } from "../config.js";
import { noteHurt, pruneHurtLog } from "./combat.js";
import { freeze } from "./freeze.js";
import { soundTo } from "./fx.js";
import { renderHud } from "./hud.js";
import { clearShotsOf, isTrackedProp, tickProps } from "./props.js";
import { GuardianSession } from "./session.js";
import type { GuardianDefinition } from "./types.js";

const DIMENSIONS = ["overworld", "nether", "the_end"];

/**
 * The Astral Guardian framework: a registry of guardian definitions, one session per player,
 * the controller-item input mapping, and the shared per-tick loop.
 *
 *     framework.register(MyGuardian);   // any number of guardians
 *     framework.start();                // once, at script load
 */
export class Framework {
    private readonly defs = new Map<string, GuardianDefinition>();
    private readonly sessions = new Map<string, GuardianSession>();
    /** Cooldown tables per "player|guardian", so they survive switching guardians. */
    private readonly cooldownStore = new Map<string, Map<string, number>>();
    private readonly hurtHooks: Array<(ev: EntityHurtBeforeEvent) => boolean> = [];
    private readonly lastRefusal = new Map<string, number>();
    private started = false;
    private running = false;

    // ---------------------------------------------------------------- registry

    register(def: GuardianDefinition): void {
        if (this.defs.has(def.id)) throw new Error(`guardian ${def.id} is already registered`);
        if (def.abilities.length === 0) throw new Error(`guardian ${def.id} has no abilities`);
        const seen = new Set<string>();
        for (const a of def.abilities) {
            if (seen.has(a.id)) throw new Error(`guardian ${def.id}: duplicate ability id ${a.id}`);
            seen.add(a.id);
        }
        this.defs.set(def.id, def);
    }

    get(id: string): GuardianDefinition | undefined {
        return this.defs.get(id);
    }

    list(): GuardianDefinition[] {
        return [...this.defs.values()].sort((a, b) => a.number - b.number);
    }

    sessionOf(playerId: string): GuardianSession | undefined {
        return this.sessions.get(playerId);
    }

    /** The guardian a player is bound to (saved choice, else the configured default, else No.001). */
    definitionFor(player: Player): GuardianDefinition | undefined {
        let saved: unknown;
        try {
            saved = player.getDynamicProperty(DP.guardian);
        } catch {
            saved = undefined;
        }
        if (typeof saved === "string" && this.defs.has(saved)) return this.defs.get(saved);
        return this.defs.get(CONFIG.defaultGuardian) ?? this.list()[0];
    }

    /** Bind a player to another registered guardian (dismisses the current one). */
    bind(player: Player, guardianId: string): boolean {
        const def = this.defs.get(guardianId);
        if (!def) return false;
        const old = this.sessions.get(player.id);
        if (old) old.dismiss();
        player.setDynamicProperty(DP.guardian, guardianId);
        player.setDynamicProperty(DP.ability, 0);
        this.sessions.set(player.id, new GuardianSession(player, def, this.cooldownsFor(player.id, def.id)));
        return true;
    }

    private cooldownsFor(playerId: string, guardianId: string): Map<string, number> {
        const key = `${playerId}|${guardianId}`;
        let table = this.cooldownStore.get(key);
        if (!table) {
            table = new Map<string, number>();
            this.cooldownStore.set(key, table);
        }
        return table;
    }

    /**
     * Let a guardian module look at damage before it is applied (after stopped time has had its say,
     * before counters). The hook runs inside a before-event: it may cancel the event and must defer
     * every change to the world with system.run. Return true to stop further handling.
     */
    onHurtBefore(hook: (ev: EntityHurtBeforeEvent) => boolean): void {
        this.hurtHooks.push(hook);
    }

    /** The controller item of a guardian. */
    itemOf(def: GuardianDefinition): string {
        return def.controllerItem ?? CONFIG.controllerItems[def.id] ?? CONFIG.controllerItem;
    }

    /** The guardian a controller item belongs to, if it is one. */
    guardianOfItem(typeId: string): GuardianDefinition | undefined {
        for (const def of this.defs.values()) if (this.itemOf(def) === typeId) return def;
        return undefined;
    }

    /** The guardian whose controller the player holds in the main hand. */
    private heldGuardian(p: Player): GuardianDefinition | undefined {
        try {
            const item = p.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand);
            return item ? this.guardianOfItem(item.typeId) : undefined;
        } catch {
            return undefined;
        }
    }

    // ---------------------------------------------------------------- wiring

    /** Subscribe to events. Call once at script load (world state is only touched after worldLoad). */
    start(): void {
        if (this.started) return;
        this.started = true;

        system.beforeEvents.startup.subscribe((ev) => {
            ev.customCommandRegistry.registerCommand(
                {
                    name: "astral:sigil",
                    description: "Receive the guardian sigils (all of them, or the one with the given number)",
                    permissionLevel: CommandPermissionLevel.Any,
                    cheatsRequired: false,
                    optionalParameters: [{ name: "number", type: CustomCommandParamType.Integer }],
                },
                (origin, number?: number) => {
                    const src = origin.sourceEntity;
                    if (!src || src.typeId !== "minecraft:player") {
                        return { status: CustomCommandStatus.Failure, message: "Only players can receive a sigil." };
                    }
                    const player = src as Player;
                    const wanted = typeof number === "number" ? this.list().filter((d) => d.number === number) : this.list();
                    if (wanted.length === 0) return { status: CustomCommandStatus.Failure, message: "There is no guardian with that number." };
                    system.run(() => {
                        for (const def of wanted) this.giveController(player, true, def);
                    });
                    return { status: CustomCommandStatus.Success };
                },
            );
        });

        // Start once the world can be used. worldLoad is the normal signal; the deferred call covers
        // script reloads, and retries until world access is allowed.
        const boot = (): void => {
            if (this.running) return;
            let players: Player[];
            try {
                players = world.getAllPlayers();
            } catch {
                system.runTimeout(boot, 10);
                return;
            }
            this.running = true;
            for (const p of players) freeze.restorePlayer(p);
            this.sweep();
            system.runInterval(() => this.tick(), 1);
        };
        world.afterEvents.worldLoad.subscribe(boot);
        system.run(boot);

        world.afterEvents.playerSpawn.subscribe((ev) => {
            const p = ev.player;
            freeze.restorePlayer(p);
            if (ev.initialSpawn && CONFIG.giveControllerOnFirstJoin) this.giveController(p, false);
        });

        world.beforeEvents.playerLeave.subscribe((ev) => {
            const id = ev.player.id;
            const s = this.sessions.get(id);
            if (!s) return;
            this.sessions.delete(id);
            system.run(() => {
                s.dismiss();
                freeze.end(id, system.currentTick, true);
                clearShotsOf(id);
            });
        });

        world.afterEvents.entityDie.subscribe((ev) => {
            const dead = ev.deadEntity;
            if (dead.typeId !== "minecraft:player") return;
            this.sessions.get(dead.id)?.dismiss();
        });

        // --- the controller: use / sneak+use
        world.afterEvents.itemUse.subscribe((ev) => {
            const def = this.guardianOfItem(ev.itemStack.typeId);
            if (!def) return;
            const p = ev.source;
            let s = this.ensureSession(p);
            if (!s) return;
            if (s.def.id !== def.id) {
                // another guardian's sigil: it takes over if nothing is out, otherwise the one that is out must go first
                if (s.state !== "dormant") {
                    const now = system.currentTick;
                    if (now - (this.lastRefusal.get(p.id) ?? -1000) >= 10) {
                        this.lastRefusal.set(p.id, now);
                        s.notify(`§cDismiss ${s.def.name} first §7(Sneak+Jump)`, now, 40);
                        soundTo(p, s.def.sounds.deny, 0.7, 1);
                    }
                    return;
                }
                if (!this.bind(p, def.id)) return;
                s = this.sessions.get(p.id);
                if (!s) return;
            }
            s.player = p;
            s.use(system.currentTick, p.isSneaking);
        });

        // --- sneak + jump: dismiss
        world.afterEvents.playerButtonInput.subscribe((ev) => {
            if (ev.newButtonState !== ButtonState.Pressed) return;
            const p = ev.player;
            const s = this.sessions.get(p.id);
            if (!s || s.frozen || s.state === "desummoning") return;
            let both = false;
            try {
                if (ev.button === InputButton.Jump) {
                    both = p.isSneaking || p.inputInfo.getButtonState(InputButton.Sneak) === ButtonState.Pressed;
                } else if (ev.button === InputButton.Sneak) {
                    both = p.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed;
                }
            } catch {
                both = false;
            }
            if (!both) return;
            const now = system.currentTick;
            if (s.state === "dormant") return; // nothing to dismiss
            s.desummon(now);
        });

        // --- ordinary attacks: the guardian strikes along
        world.afterEvents.entityHitEntity.subscribe((ev) => {
            const src = ev.damagingEntity;
            if (src.typeId !== "minecraft:player") return;
            this.sessions.get(src.id)?.ownerAttacked(system.currentTick, ev.hitEntity);
        });
        world.afterEvents.playerSwingStart.subscribe(
            (ev) => {
                const id = ev.player.id;
                // one tick later, so a real hit in the same tick (which knows its target) goes first
                system.run(() => this.sessions.get(id)?.ownerAttacked(system.currentTick, undefined));
            },
            { swingSource: EntitySwingSource.Attack },
        );

        // --- damage pipeline
        world.afterEvents.entityHurt.subscribe((ev) => noteHurt(ev.hurtEntity));
        world.beforeEvents.entityHurt.subscribe((ev) => {
            try {
                const victim = ev.hurtEntity;
                if (this.isGuardianEntity(victim)) {
                    ev.cancel = true;
                    return;
                }
                if (freeze.onHurtBefore(ev)) return;
                for (const hook of this.hurtHooks) if (hook(ev)) return;
                const s = this.sessions.get(victim.id);
                const guard = s?.guard;
                if (!s || !guard || system.currentTick > guard.until) return;
                const attacker = ev.damageSource.damagingEntity;
                const projectile = ev.damageSource.damagingProjectile;
                if (!attacker && !projectile) return; // falls, fire, drowning ... are not parried
                if (attacker && attacker.id === victim.id) return;
                ev.cancel = true;
                const damage = ev.damage;
                system.run(() => {
                    try {
                        guard.onHit(attacker, damage, projectile);
                    } catch (e) {
                        console.warn(`[astral] guard handler failed: ${e}`);
                    }
                });
            } catch (e) {
                console.warn(`[astral] hurt pipeline failed: ${e}`);
            }
        });
        world.beforeEvents.explosion.subscribe((ev) => freeze.onExplosionBefore(ev));

        // --- operator helpers:  /scriptevent astral:sigil | astral:reset | astral:bind <id> | astral:list | astral:debug
        system.afterEvents.scriptEventReceive.subscribe(
            (ev) => {
                const who = ev.sourceEntity;
                const player = who && who.typeId === "minecraft:player" ? (who as Player) : undefined;
                switch (ev.id) {
                    case "astral:sigil":
                        if (player) this.giveController(player, true);
                        break;
                    case "astral:reset":
                        if (player) this.sessions.get(player.id)?.resetCooldowns();
                        break;
                    case "astral:bind":
                        if (player && !this.bind(player, ev.message.trim())) {
                            player.sendMessage(`§cUnknown guardian "${ev.message.trim()}". Known: ${this.list().map((d) => d.id).join(", ")}`);
                        }
                        break;
                    case "astral:list":
                        player?.sendMessage(this.list().map((d) => `§dNo.${String(d.number).padStart(3, "0")} §f${d.name} §7(${d.id})`).join("\n"));
                        break;
                    case "astral:debug":
                        CONFIG.debug = !CONFIG.debug;
                        player?.sendMessage(`§7[astral] debug ${CONFIG.debug ? "on" : "off"}`);
                        break;
                    default:
                        break;
                }
            },
            { namespaces: ["astral"] },
        );
    }

    // ---------------------------------------------------------------- helpers

    private ensureSession(p: Player): GuardianSession | undefined {
        let s = this.sessions.get(p.id);
        if (!s) {
            const def = this.definitionFor(p);
            if (!def) return undefined;
            s = new GuardianSession(p, def, this.cooldownsFor(p.id, def.id));
            this.sessions.set(p.id, s);
        }
        return s;
    }

    private isGuardianEntity(e: Entity): boolean {
        for (const s of this.sessions.values()) {
            if (s.entity && s.entity.id === e.id) return true;
        }
        return false;
    }

    /** Put a controller item in a player's inventory (once per player unless `force`). */
    /**
     * Hand out controller items: the one of `only`, or every guardian's. Without `force` each item is
     * given once per player (so players who joined before a guardian existed receive its sigil later).
     */
    giveController(player: Player, force: boolean, only?: GuardianDefinition): void {
        try {
            const given: GuardianDefinition[] = [];
            for (const def of only ? [only] : this.list()) {
                const flag = def.id === CONFIG.defaultGuardian ? DP.gotSigil : `${DP.gotSigil}_${def.number}`;
                if (!force && player.getDynamicProperty(flag)) continue;
                const item = new ItemStack(this.itemOf(def), 1);
                item.keepOnDeath = true; // a sigil handed out by the add-on survives its owner's death
                const inv = player.getComponent("minecraft:inventory");
                const left = inv ? inv.container.addItem(item) : item;
                if (left) player.dimension.spawnItem(left, player.location);
                player.setDynamicProperty(flag, true);
                given.push(def);
            }
            if (given.length === 0) return;
            const names = given.map((d) => `§dNo.${String(d.number).padStart(3, "0")} ${d.name}§f`).join(", ");
            player.sendMessage(
                `§d* §fYou received ${given.length === 1 ? "the sigil" : "the sigils"} of ${names}.\n` +
                "§7Each guardian has its own sigil. Hold one and: Use = summon / cast  §8|  §7Sneak+Use = next ability  §8|  §7Sneak+Jump = dismiss",
            );
        } catch (e) {
            console.warn(`[astral] could not give the controller item: ${e}`);
        }
    }

    private holdsController(p: Player): boolean {
        return this.heldGuardian(p) !== undefined;
    }

    // ---------------------------------------------------------------- per tick

    private tick(): void {
        const now = system.currentTick;
        let players: Player[];
        try {
            players = world.getAllPlayers();
        } catch {
            return;
        }
        const online = new Set<string>();
        let index = 0;
        for (const p of players) {
            online.add(p.id);
            let s = this.ensureSession(p);
            if (!s) continue;
            if (s.state === "dormant") {
                // with nothing out, the sigil in hand decides which guardian the player is talking to
                const held = this.heldGuardian(p);
                if (held && held.id !== s.def.id && this.bind(p, held.id)) s = this.sessions.get(p.id) ?? s;
            }
            s.player = p;
            try {
                s.tick(now);
            } catch (e) {
                console.warn(`[astral] session tick failed: ${e}`);
                try {
                    s.dismiss();
                } catch {
                    /* give up on this guardian */
                }
            }
            if ((now + index) % CONFIG.hudInterval === 0) this.hud(s, now);
            index++;
        }
        for (const [id, s] of this.sessions) {
            if (online.has(id)) continue;
            this.sessions.delete(id);
            try {
                s.dismiss();
            } catch {
                /* owner is gone */
            }
            freeze.end(id, now, true);
        }
        try {
            tickProps(now);
        } catch (e) {
            console.warn(`[astral] props tick failed: ${e}`);
        }
        try {
            freeze.tick(now);
        } catch (e) {
            console.warn(`[astral] freeze tick failed: ${e}`);
            freeze.endAll(now);
        }
        if (now % CONFIG.sweepInterval === 0) this.sweep();
        if (now % 200 === 0) pruneHurtLog(now);
    }

    private hud(s: GuardianSession, now: number): void {
        if (s.state === "dormant" && !this.holdsController(s.player)) return;
        try {
            s.player.onScreenDisplay.setActionBar(renderHud(s, now));
        } catch {
            /* player is between dimensions */
        }
    }

    /** Remove guardian entities nobody owns (left over from a script reload or a manual /summon). */
    private sweep(): void {
        const owned = new Set<string>();
        for (const s of this.sessions.values()) if (s.entity) owned.add(s.entity.id);
        for (const dimId of DIMENSIONS) {
            let list: Entity[];
            try {
                list = world.getDimension(dimId).getEntities({ families: [GUARDIAN_FAMILY] });
            } catch {
                continue;
            }
            for (const e of list) {
                if (owned.has(e.id)) continue;
                try {
                    e.remove();
                } catch {
                    /* already gone */
                }
            }
            // helper entities (blades, monuments) that no ability is tracking any more
            let helpers: Entity[];
            try {
                helpers = world.getDimension(dimId).getEntities({ families: [PROP_FAMILY] });
            } catch {
                continue;
            }
            for (const e of helpers) {
                if (isTrackedProp(e.id)) continue;
                try {
                    e.remove();
                } catch {
                    /* already gone */
                }
            }
        }
    }
}

export const framework = new Framework();
