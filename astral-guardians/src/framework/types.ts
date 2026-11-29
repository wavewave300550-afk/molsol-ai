import type { Entity, Player, Vector3 } from "@minecraft/server";
import type { GuardianSession } from "./session.js";

/** Where a guardian hovers relative to its owner while idle (blocks). */
export interface FollowOffset {
    /** Distance behind the owner. */
    back: number;
    /** Distance to the owner's right (negative = left). */
    side: number;
    /** Height above the owner's feet. */
    up: number;
}

/**
 * What the guardian entity is currently attached to. The mover resolves the anchor to a
 * world position + facing every tick, so abilities only ever say *where the guardian should be*.
 */
export type Anchor =
    /** Hover behind the owner (optionally with a different offset). */
    | { kind: "follow"; offset?: Partial<FollowOffset> }
    /** Stand in front of the owner, facing where the owner looks. `aim` tilts the body with the owner's pitch. */
    | { kind: "front"; distance: number; side?: number; up?: number; aim?: boolean }
    /** Stand next to a target, on the owner's side of it, facing it. */
    | { kind: "entity"; target: Entity; distance: number; up?: number }
    /** Hold a fixed world position. */
    | { kind: "point"; location: Vector3; yaw: number };

export interface AbilityContext {
    session: GuardianSession;
    /** The owner. */
    player: Player;
    /** The guardian entity (always valid when an ability is activated). */
    guardian: Entity;
    /** Current server tick. */
    now: number;
    /** True when this activation comes from the use button being held down, not from a fresh press. */
    held: boolean;
}

export interface AbilityDefinition {
    /** Unique within the guardian, e.g. "flurry". */
    id: string;
    /** Name shown on the action bar. */
    name: string;
    /** Cooldown in ticks, charged when the ability activates. */
    cooldown: number;
    /** Marks the guardian's ultimate (drawn differently on the action bar). */
    ultimate?: boolean;
    /** Return a short reason to refuse activation right now (shown to the player). */
    canUse?(ctx: AbilityContext): string | undefined;
    /**
     * Start the ability - normally by building an Action and handing it to `session.startAction`.
     * Return false if nothing happened; no cooldown is charged in that case.
     */
    activate(ctx: AbilityContext): boolean | void;
}

export interface BasicAttackDefinition {
    /** Minimum ticks between two follow-up attacks. */
    minInterval: number;
    /** The owner attacked. `target` is the entity the owner hit, if any. */
    onAttack(ctx: AbilityContext, target: Entity | undefined): void;
}

export interface GuardianSounds {
    summon: string;
    desummon: string;
    /** Played to the owner when the selected ability changes. */
    switch: string;
    /** Played to the owner when an ability is not ready. */
    deny: string;
    /** Played to the owner when the selected ability comes off cooldown. */
    ready?: string;
}

/**
 * Everything the framework needs to know about one guardian. Register it with
 * `framework.register(definition)` - see docs/ADDING_A_GUARDIAN.md.
 */
export interface GuardianDefinition {
    /** Unique id, e.g. "astral:midnight_sentinel". */
    id: string;
    /** Catalogue number (No.001 ...). */
    number: number;
    /** Display name. */
    name: string;
    /** Controller item of this guardian (default: the entry in CONFIG.controllerItems, else CONFIG.controllerItem). */
    controllerItem?: string;
    /** Minecraft colour code of the name on the action bar (default "§d"). */
    hudColor?: string;
    /** Identifier of the behaviour-pack entity that embodies the guardian. */
    entityType: string;
    /** Values of the `astral:pose` property the framework itself sets. */
    poses: { idle: number; summon: number; desummon: number };
    /** Length of the summon / desummon animations in ticks. */
    summonTicks: number;
    desummonTicks: number;
    follow: FollowOffset;
    sounds: GuardianSounds;
    /** Follow-up attack performed when the owner attacks. */
    basicAttack?: BasicAttackDefinition;
    /** Abilities in selection order. */
    abilities: AbilityDefinition[];
    onSummon?(session: GuardianSession): void;
    /** Called whenever the guardian goes away for any reason (desummon, owner death, owner leaving). */
    onDismiss?(session: GuardianSession): void;
    onTick?(session: GuardianSession, now: number): void;
    /** Extra status text for the action bar (e.g. a running effect). */
    hudStatus?(session: GuardianSession, now: number): string | undefined;
}
