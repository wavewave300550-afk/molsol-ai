import { Entity, Player } from "@minecraft/server";
import { CONFIG, DP, PROP } from "../config.js";
import { Action } from "./action.js";
import { freeze } from "./freeze.js";
import * as fx from "./fx.js";
import { add, scale, yawForward } from "./math.js";
import { MoverState, moveGuardian, newMoverState, resolveAnchor } from "./mover.js";
import type { AbilityContext, AbilityDefinition, Anchor, GuardianDefinition } from "./types.js";

export type SessionState = "dormant" | "summoning" | "active" | "desummoning";

/** While a guard window is open, damage dealt to the owner by another entity is intercepted. */
export interface GuardWindow {
    /** Last tick (inclusive) the window is open. */
    until: number;
    /** Called on the tick after an attack was absorbed. May be called for several attackers. */
    onHit(attacker: Entity | undefined, damage: number, projectile: Entity | undefined): void;
}

function safe(what: string, fn: () => void): void {
    try {
        fn();
    } catch (e) {
        console.warn(`[astral] ${what} failed: ${e}`);
    }
}

/**
 * One player's bond with one guardian: the entity, the selected ability, cooldowns, the action
 * currently playing out, and the input rules of the controller item.
 */
export class GuardianSession {
    readonly playerId: string;
    /** Refreshed by the framework every tick (player objects do not survive a respawn). */
    player: Player;
    def: GuardianDefinition;
    entity: Entity | undefined = undefined;
    state: SessionState = "dormant";
    abilityIndex = 0;
    action: Action | undefined = undefined;
    anchor: Anchor = { kind: "follow" };
    /** True while the owner is held inside someone else's stopped time. */
    frozen = false;
    guard: GuardWindow | undefined = undefined;
    /**
     * Set by a guardian that is away on other business (hidden inside a host, say): while it holds
     * a reason, abilities and follow-up attacks are refused and the reason is shown instead.
     */
    sealed: string | undefined = undefined;
    /** Scratch space for guardian-specific state. */
    readonly data = new Map<string, unknown>();

    private stateUntil = 0;
    private readonly cooldowns: Map<string, number>;
    private readonly pendingReady = new Set<string>();
    private gcdUntil = 0;
    private mover: MoverState = newMoverState();
    private pose = -1;
    private moving = false;
    private stillTicks = 0;
    private aim = 0;
    private lastUseTick = -1000;
    private lastCycleTick = -1000;
    private lastDenyTick = -1000;
    private lastBasicTick = -1000;
    private castLock = false;
    private notice: { text: string; until: number } | undefined = undefined;

    /**
     * @param cooldowns cooldown table to use; the framework passes one per player and guardian so
     *                  that switching guardians back and forth cannot be used to skip a cooldown.
     */
    constructor(player: Player, def: GuardianDefinition, cooldowns?: Map<string, number>) {
        this.playerId = player.id;
        this.player = player;
        this.def = def;
        this.cooldowns = cooldowns ?? new Map<string, number>();
        for (const id of this.cooldowns.keys()) this.pendingReady.add(id);
        try {
            const saved = player.getDynamicProperty(DP.ability);
            if (typeof saved === "number" && saved >= 0 && saved < def.abilities.length) this.abilityIndex = Math.floor(saved);
        } catch {
            /* fresh player */
        }
    }

    // ---------------------------------------------------------------- queries

    get ability(): AbilityDefinition {
        return this.def.abilities[this.abilityIndex] ?? this.def.abilities[0];
    }

    /** True when the guardian is out and able to act. */
    get ready(): boolean {
        return this.state === "active" && !!this.entity && this.entity.isValid;
    }

    /** An ability (not a mere follow-up attack) is playing out. */
    get busy(): boolean {
        return !!this.action && !this.action.interruptible;
    }

    cooldownLeft(abilityId: string, now: number): number {
        return Math.max(0, (this.cooldowns.get(abilityId) ?? 0) - now);
    }

    setCooldown(abilityId: string, readyTick: number): void {
        this.cooldowns.set(abilityId, readyTick);
        this.pendingReady.add(abilityId);
    }

    resetCooldowns(): void {
        this.cooldowns.clear();
        this.pendingReady.clear();
        this.gcdUntil = 0;
    }

    noticeText(now: number): string | undefined {
        return this.notice && now <= this.notice.until ? this.notice.text : undefined;
    }

    context(now: number, held = false): AbilityContext {
        return { session: this, player: this.player, guardian: this.entity as Entity, now, held };
    }

    // ---------------------------------------------------------------- services for abilities

    /** Show a short message on the owner's action bar. */
    notify(text: string, now: number, ticks = 30): void {
        this.notice = { text, until: now + ticks };
    }

    /** Drive the client animation state (`astral:pose`). */
    setPose(pose: number): void {
        if (pose === this.pose) return;
        this.pose = pose;
        this.setProp(PROP.pose, pose);
    }

    /** Set any synced entity property on the guardian, ignoring failures. */
    setProp(name: string, value: boolean | number | string): void {
        const g = this.entity;
        if (!g || !g.isValid) return;
        try {
            g.setProperty(name, value);
        } catch (e) {
            if (CONFIG.debug) console.warn(`[astral] setProperty ${name} failed: ${e}`);
        }
    }

    /** Re-anchor the guardian. `snap` teleports it there instead of gliding. */
    setAnchor(anchor: Anchor, snap = false): void {
        this.anchor = anchor;
        if (snap) this.mover.snap = true;
    }

    /**
     * Create and start a new action, cancelling whatever was playing first. Always call this
     * *before* setting the pose/anchor for the new action: the cancelled action's end handler
     * normally resets the stance.
     */
    begin(name: string, length: number, interruptible = false): Action {
        const a = new Action(name, length);
        a.interruptible = interruptible;
        this.startAction(a);
        return a;
    }

    /** Start an action, cancelling whatever was playing. */
    startAction(action: Action): void {
        const prev = this.action;
        this.action = action;
        if (prev && prev !== action) prev.finish("cancel");
    }

    cancelAction(): void {
        const a = this.action;
        this.action = undefined;
        if (a) a.finish("cancel");
    }

    // ---------------------------------------------------------------- summon / dismiss

    private spawn(): boolean {
        const p = this.player;
        try {
            const rot = p.getRotation();
            const pos = add(p.location, scale(yawForward(rot.y), -0.5));
            pos.y += 0.2;
            const e = p.dimension.spawnEntity(this.def.entityType, pos, { initialRotation: rot.y });
            this.entity = e;
            try {
                e.setDynamicProperty("astral:owner", p.id);
            } catch {
                /* cosmetic only */
            }
            this.pose = this.def.poses.summon; // the entity spawns in its summon pose
            this.moving = false;
            this.stillTicks = 0;
            this.aim = 0;
            this.mover = newMoverState();
            this.anchor = { kind: "follow" };
            return true;
        } catch (e) {
            if (CONFIG.debug) console.warn(`[astral] could not spawn ${this.def.entityType}: ${e}`);
            this.entity = undefined;
            return false;
        }
    }

    summon(now: number): boolean {
        if (this.state !== "dormant" || now < this.gcdUntil) return false;
        if (!this.spawn()) {
            this.notify("§cThe guardian cannot manifest here", now);
            return false;
        }
        this.state = "summoning";
        this.stateUntil = now + this.def.summonTicks;
        const g = this.entity as Entity;
        fx.sound(g.dimension, this.def.sounds.summon, g.location, 1, 1);
        return true;
    }

    /** Graceful dismissal with the desummon animation. */
    desummon(now: number): boolean {
        if (this.state !== "active" && this.state !== "summoning") return false;
        const g = this.entity;
        if (!g || !g.isValid) {
            this.dismiss();
            return true;
        }
        this.cancelAction();
        this.guard = undefined;
        safe("onDismiss", () => this.def.onDismiss?.(this));
        this.setPose(this.def.poses.desummon);
        this.state = "desummoning";
        this.stateUntil = now + this.def.desummonTicks;
        this.gcdUntil = this.stateUntil + 6;
        this.anchor = { kind: "follow", offset: { back: 0.15, side: 0, up: 0.1 } };
        fx.sound(g.dimension, this.def.sounds.desummon, g.location, 1, 1);
        return true;
    }

    /** Immediate removal: owner died or left, the entity was lost, or the session is being torn down. */
    dismiss(): void {
        const was = this.state;
        this.cancelAction();
        this.guard = undefined;
        const g = this.entity;
        this.entity = undefined;
        this.state = "dormant";
        this.pose = -1;
        this.anchor = { kind: "follow" };
        this.castLock = false;
        if (g && g.isValid) {
            try {
                g.remove();
            } catch {
                /* already gone */
            }
        }
        if (was === "active" || was === "summoning") safe("onDismiss", () => this.def.onDismiss?.(this));
    }

    // ---------------------------------------------------------------- controller input

    /** The owner pressed "use" while holding the controller item. */
    use(now: number, sneaking: boolean): void {
        // The game repeats the use event while the button is held; treat closely spaced events as one hold.
        const held = now - this.lastUseTick <= 5;
        this.lastUseTick = now;
        if (this.frozen) return;
        if (sneaking) {
            if (now - this.lastCycleTick < 4) return;
            this.lastCycleTick = now;
            this.cycle();
            return;
        }
        switch (this.state) {
            case "dormant":
                if (this.summon(now)) this.castLock = true; // the press that summons never also casts
                break;
            case "active":
                if (this.castLock) {
                    if (held) return;
                    this.castLock = false;
                }
                this.cast(now, held);
                break;
            default:
                break; // mid summon / desummon
        }
    }

    /** Select the next ability (works whether or not the guardian is out). */
    cycle(): void {
        const n = this.def.abilities.length;
        if (n === 0) return;
        this.abilityIndex = (this.abilityIndex + 1) % n;
        try {
            this.player.setDynamicProperty(DP.ability, this.abilityIndex);
        } catch {
            /* not critical */
        }
        this.notice = undefined;
        fx.soundTo(this.player, this.def.sounds.switch, 0.8, 1 + this.abilityIndex * 0.06);
    }

    private cast(now: number, held: boolean): void {
        const ab = this.ability;
        const g = this.entity;
        if (!ab || !g || !g.isValid) return;
        if (this.sealed) {
            if (!held && now - this.lastDenyTick >= 10) {
                this.lastDenyTick = now;
                this.notify(this.sealed, now);
                fx.soundTo(this.player, this.def.sounds.deny, 0.7, 1);
            }
            return;
        }
        if (this.busy || now < this.gcdUntil) return;
        const left = this.cooldownLeft(ab.id, now);
        if (left > 0) {
            if (!held && now - this.lastDenyTick >= 10) {
                this.lastDenyTick = now;
                fx.soundTo(this.player, this.def.sounds.deny, 0.7, 1);
            }
            return;
        }
        const ctx = this.context(now, held);
        const refusal = ab.canUse?.(ctx);
        if (refusal) {
            this.notify(refusal, now);
            if (!held) fx.soundTo(this.player, this.def.sounds.deny, 0.7, 1);
            return;
        }
        let started: boolean | void = false;
        try {
            started = ab.activate(ctx);
        } catch (e) {
            console.warn(`[astral] ability ${ab.id} failed to start: ${e}`);
            this.cancelAction();
            this.resetStance();
            return;
        }
        if (started === false) return;
        this.setCooldown(ab.id, now + ab.cooldown);
        this.gcdUntil = now + CONFIG.globalCooldown;
    }

    /** The owner swung at something (or at the air, when `target` is undefined). */
    ownerAttacked(now: number, target: Entity | undefined): void {
        const basic = this.def.basicAttack;
        if (!basic || !this.ready || this.frozen || this.busy || this.sealed) return;
        if (now - this.lastBasicTick < basic.minInterval) return;
        this.lastBasicTick = now;
        try {
            basic.onAttack(this.context(now), target);
        } catch (e) {
            console.warn(`[astral] basic attack failed: ${e}`);
            this.cancelAction();
            this.resetStance();
        }
    }

    /** Back to hovering behind the owner in the idle pose. */
    resetStance(): void {
        this.setPose(this.def.poses.idle);
        this.anchor = { kind: "follow" };
    }

    // ---------------------------------------------------------------- per tick

    tick(now: number): void {
        this.frozen = freeze.isFrozenId(this.playerId);
        if (this.pendingReady.size > 0) this.announceReady(now);
        if (this.state === "dormant") return;
        if (!this.player.isValid) return; // the owner is between dimensions (or leaving): wait
        const g = this.entity;
        if (!g || !g.isValid) {
            this.dismiss();
            return;
        }
        const p = this.player;
        if (g.dimension.id !== p.dimension.id) {
            this.followAcrossDimensions(now);
            return;
        }
        if (this.frozen) {
            // held in stopped time: nothing advances
            this.stateUntil++;
            try {
                g.clearVelocity();
            } catch {
                /* ignore */
            }
            return;
        }
        if (this.state === "summoning") {
            if (now >= this.stateUntil) {
                this.state = "active";
                this.setPose(this.def.poses.idle);
                safe("onSummon", () => this.def.onSummon?.(this));
            }
        } else if (this.state === "desummoning") {
            if (now >= this.stateUntil) {
                this.entity = undefined;
                this.state = "dormant";
                this.pose = -1;
                this.anchor = { kind: "follow" };
                try {
                    g.remove();
                } catch {
                    /* already gone */
                }
                return;
            }
        } else {
            this.stepAction(now);
            if (this.guard && now > this.guard.until) this.guard = undefined;
        }
        if (!g.isValid) return;
        this.updateMoving();
        this.place();
        if (this.state === "active") {
            const hook = this.def.onTick;
            if (hook) safe("onTick", () => hook(this, now));
        }
    }

    private stepAction(now: number): void {
        const a = this.action;
        if (!a) return;
        try {
            if (!a.step(now) && this.action === a) this.action = undefined;
        } catch (e) {
            console.warn(`[astral] action ${a.name} failed: ${e}`);
            a.finish("cancel");
            if (this.action === a) {
                this.action = undefined;
                this.resetStance();
            }
        }
    }

    private updateMoving(): void {
        let speed = 0;
        try {
            const v = this.player.getVelocity();
            speed = Math.hypot(v.x, v.z);
        } catch {
            speed = 0;
        }
        if (speed > 0.06) {
            this.stillTicks = 0;
            if (!this.moving) {
                this.moving = true;
                this.setProp(PROP.moving, true);
            }
        } else if (this.moving && ++this.stillTicks >= 5) {
            this.moving = false;
            this.setProp(PROP.moving, false);
        }
    }

    private place(): void {
        const g = this.entity;
        if (!g || !g.isValid) return;
        let want;
        try {
            want = resolveAnchor(this.player, this.anchor, this.def.follow);
        } catch {
            return;
        }
        const aim = Math.round(want.aim / 2) * 2;
        if (aim !== this.aim) {
            this.aim = aim;
            this.setProp(PROP.aim, aim);
        }
        moveGuardian(g, this.player, this.mover, want);
    }

    private followAcrossDimensions(now: number): void {
        const old = this.entity;
        this.cancelAction();
        this.guard = undefined;
        if (old && old.isValid) {
            try {
                old.remove();
            } catch {
                /* already gone */
            }
        }
        this.entity = undefined;
        if (this.state === "desummoning" || !this.spawn()) {
            const was = this.state;
            this.state = "dormant";
            this.pose = -1;
            if (was !== "desummoning") safe("onDismiss", () => this.def.onDismiss?.(this));
            return;
        }
        this.state = "summoning";
        this.stateUntil = now + this.def.summonTicks;
    }

    private announceReady(now: number): void {
        for (const id of [...this.pendingReady]) {
            if (this.cooldownLeft(id, now) > 0) continue;
            this.pendingReady.delete(id);
            const sound = this.def.sounds.ready;
            if (sound && this.ability.id === id && this.state !== "dormant") fx.soundTo(this.player, sound, 0.5, 1.5);
        }
    }
}
