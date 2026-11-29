/**
 * Global tunables for the Astral Guardian framework.
 * Everything a server owner is likely to want to change lives here; guardian-specific
 * numbers (damage, cooldowns, ranges) live next to each guardian definition.
 */
export const CONFIG = {
    /** Controller item of a guardian that names none of its own. */
    controllerItem: "astral:sigil",
    /**
     * Every guardian has its own controller item: holding it selects that guardian, using it
     * summons it. Guardian id -> item id.
     */
    controllerItems: {
        "astral:midnight_sentinel": "astral:sigil",
        "astral:noon_sovereign": "astral:sigil_noon",
        "astral:dawn_mender": "astral:sigil_dawn",
        "astral:dusk_lamplighter": "astral:sigil_dusk",
        "astral:vernal_warden": "astral:sigil_vernal",
    } as Record<string, string>,
    /** Hand every player the controllers the first time they join a world. */
    giveControllerOnFirstJoin: true,
    /** Guardian a player is bound to when nothing else has been chosen. */
    defaultGuardian: "astral:midnight_sentinel",

    /**
     * How the guardian entity is moved.
     *  - "smooth":   steered with velocity, so clients interpolate it (falls back to "teleport"
     *                automatically if the server does not move it as commanded).
     *  - "teleport": snapped to its anchor every tick.
     */
    followMode: "smooth" as "smooth" | "teleport",

    /**
     * Whether guardian abilities may affect other players.
     *  - "gamerule": follow the world's PvP game rule (default)
     *  - true / false: force on / off
     */
    pvp: "gamerule" as "gamerule" | boolean,
    /** Tamed animals are never hit by abilities. */
    protectTamed: true,
    /** Villagers, wandering traders and golems are never hit by area abilities. */
    protectVillagers: true,

    /** Ticks between action-bar refreshes. */
    hudInterval: 4,
    /** Minimum ticks between two ability activations by the same player. */
    globalCooldown: 8,
    /** Ticks an orphaned guardian entity may exist before the sweeper removes it. */
    sweepInterval: 100,

    /** Verbose warnings in the content log (script errors are always logged). */
    debug: false,
};

/** Families that area abilities never damage. */
export const PROTECTED_FAMILIES = ["villager", "wandering_trader", "irongolem", "snowgolem", "npc"];
/** Families that are never valid targets at all. */
export const IGNORED_FAMILIES = ["astral_guardian", "inanimate"];

export const NAMESPACE = "astral";
export const GUARDIAN_FAMILY = "astral_guardian";
/** Family of helper entities spawned by abilities (thrown blades, falling monuments ...). */
export const PROP_FAMILY = "astral_prop";

/** Synced entity properties every guardian entity defines (see docs/ADDING_A_GUARDIAN.md). */
export const PROP = {
    pose: "astral:pose",
    moving: "astral:moving",
    aim: "astral:aim",
    tsActive: "astral:ts_active",
} as const;

/** Dynamic property keys. */
export const DP = {
    gotSigil: "astral:got_sigil",
    guardian: "astral:guardian",
    ability: "astral:ability",
    locked: "astral:locked",
} as const;
