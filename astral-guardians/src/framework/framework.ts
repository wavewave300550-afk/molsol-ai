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
    private readonly lastSwitch = new Map<string, number>();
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

    /**
     * Bind a player to a guardian by catalogue number, or to the next one in the catalogue.
     * Only possible while no guardian is out. Returns the new definition, if any.
     */
    switchGuardian(player: Player, number?: number): GuardianDefinition | undefined {
        const all = this.list();
        if (all.length < 2) return undefined;
        const current = this.sessions.get(player.id);
        if (current && current.state !== "dormant") {
            current.notify("§cDismiss your guardian first", system.currentTick);
            return undefined;
        }
        const now = this.definitionFor(player);
        let next: GuardianDefinition | undefined;
        if (number === undefined) next = all[(all.findIndex((d) => d.id === now?.id) + 1) % all.length];
        else next = all.find((d) => d.number === number);
        if (!next || next.id === now?.id || !this.bind(player, next.id)) return undefined;
        soundTo(player, next.sounds.switch, 0.9, 0.8);
        this.sessions.get(player.id)?.notify(`§eBound to No.${String(next.number).padStart(3, "0")}`, system.currentTick, 50);
        return next;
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
                    description: "Receive an Astral Sigil, the guardian controller",
                    permissionLevel: CommandPermissionLevel.Any,
                    cheatsRequired: false,
                },
                (origin) => {
                    const src = origin.sourceEntity;
                    if (!src || src.typeId !== "minecraft:player") {
                        return { status: CustomCommandStatus.Failure, message: "Only players can receive a sigil." };
                    }
                    const player = src as Player;
                    system.run(() => this.giveController(player, true));
                    return { status: CustomCommandStatus.Success };
                },
            );
            ev.customCommandRegistry.registerCommand(
                {
                    name: "astral:guardian",
                    description: "Bind yourself to the next guardian, or to the one with the given number",
                    permissionLevel: CommandPermissionLevel.Any,
                    cheatsRequired: false,
                    optionalParameters: [{ name: "number", type: CustomCommandParamType.Integer }],
                },
                (origin, number?: number) => {
                    const src = origin.sourceEntity;
                    if (!src || src.typeId !== "minecraft:player") {
                        return { status: CustomCommandStatus.Failure, message: "Only players have guardians." };
                    }
                    const player = src as Player;
                    system.run(() => {
                        const def = this.switchGuardian(player, typeof number === "number" ? number : undefined);
                        player.sendMessage(def
                            ? `§eYour guardian is now §lNo.${String(def.number).padStart(3, "0")} ${def.name}`
                            : "§cCould not switch guardian (dismiss the current one first, or check the number).");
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
            if (ev.itemStack.typeId !== CONFIG.controllerItem) return;
            const p = ev.source;
            const s = this.ensureSession(p);
            if (!s) return;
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
            if (s.state === "dormant") {
                // nothing to dismiss: with the controller in hand the same gesture picks the next guardian
                if (this.defs.size < 2 || !this.holdsController(p)) return;
                if (now - (this.lastSwitch.get(p.id) ?? -1000) < 15) return;
                this.lastSwitch.set(p.id, now);
                this.switchGuardian(p);
                return;
            }
            if (s.desummon(now)) this.lastSwitch.set(p.id, now + 10); // do not also switch on the same press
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
    giveController(player: Player, force: boolean): void {
        try {
            if (!force && player.getDynamicProperty(DP.gotSigil)) return;
            const item = new ItemStack(CONFIG.controllerItem, 1);
            item.keepOnDeath = true; // a sigil handed out by the add-on survives its owner's death
            const inv = player.getComponent("minecraft:inventory");
            const left = inv ? inv.container.addItem(item) : item;
            if (left) player.dimension.spawnItem(left, player.location);
            player.setDynamicProperty(DP.gotSigil, true);
            const def = this.definitionFor(player);
            player.sendMessage(
                `§d* §fYou received the §dAstral Sigil§f.${def ? ` Your guardian: §dNo.${String(def.number).padStart(3, "0")} ${def.name}§f.` : ""}\n` +
                "§7Use: summon / cast  §8|  §7Sneak+Use: next ability  §8|  §7Sneak+Jump: dismiss" +
                (this.defs.size > 1 ? "\n§7Sneak+Jump with no guardian out (sigil in hand): choose another guardian" : ""),
            );
        } catch (e) {
            console.warn(`[astral] could not give the controller item: ${e}`);
        }
    }

    private holdsController(p: Player): boolean {
        try {
            const item = p.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand);
            return !!item && item.typeId === CONFIG.controllerItem;
        } catch {
            return false;
        }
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
            const s = this.ensureSession(p);
            if (!s) continue;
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
