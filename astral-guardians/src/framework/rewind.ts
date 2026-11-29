import { Entity, Player, Vector3, Vector2, system } from "@minecraft/server";
import { IGNORED_FAMILIES } from "../config.js";
import { freeze, pvpEnabled } from "./freeze.js";
import { ledger } from "./ledger.js";

/**
 * Rolling history of a fight, and the means to put it back.
 *
 * `record` notes where every living thing around a player stands and how healthy it is; a guardian
 * calls it about once a second. `apply` returns the scene to the oldest note inside a time span:
 * creatures that are still alive go back to where they stood, with the health they had, and block
 * changes made since are undone through the block ledger.
 *
 * What a rewind deliberately does NOT touch, so that it can never be used to copy things or to
 * corrupt a world: inventories, item entities, experience, status effects, anything that died
 * (the dead stay dead and keep what they dropped), anything born since, containers and other
 * blocks with contents. Other players are only moved when the world allows PvP.
 */

interface Mark {
    entity: Entity;
    location: Vector3;
    rotation: Vector2;
    health: number;
}

interface Frame {
    tick: number;
    dimension: string;
    marks: Mark[];
}

export interface RewindResult {
    /** Tick of the state that was restored. */
    tick: number;
    /** Creatures that were put back. */
    moved: Entity[];
    restored: number;
    removed: number;
    unpaid: number;
}

const MAX_FRAMES = 40;
const MAX_MARKS = 96;

function living(e: Entity): number | undefined {
    try {
        const fam = e.getComponent("minecraft:type_family");
        if (fam) for (const f of IGNORED_FAMILIES) if (fam.hasTypeFamily(f)) return undefined;
        const h = e.getComponent("minecraft:health");
        return h && h.currentValue > 0 ? h.currentValue : undefined;
    } catch {
        return undefined;
    }
}

class Rewind {
    private readonly histories = new Map<string, Frame[]>();

    /** Note the state of everything alive within `radius` of the player. */
    record(owner: Player, radius: number, now: number): void {
        let found: Entity[];
        try {
            found = owner.dimension.getEntities({ location: owner.location, maxDistance: radius, closest: MAX_MARKS });
        } catch {
            return;
        }
        const marks: Mark[] = [];
        for (const e of found) {
            const health = living(e);
            if (health === undefined) continue;
            try {
                marks.push({ entity: e, location: { ...e.location }, rotation: e.getRotation(), health });
            } catch {
                /* gone */
            }
        }
        let frames = this.histories.get(owner.id);
        if (!frames) {
            frames = [];
            this.histories.set(owner.id, frames);
        }
        frames.push({ tick: now, dimension: owner.dimension.id, marks });
        if (frames.length > MAX_FRAMES) frames.shift();
    }

    forget(ownerId: string): void {
        this.histories.delete(ownerId);
    }

    /** How far back (in ticks) this player's history reaches, at most `span`. */
    reach(ownerId: string, span: number, now: number): number {
        const f = this.frameFor(ownerId, span, now);
        return f ? now - f.tick : 0;
    }

    private frameFor(ownerId: string, span: number, now: number): Frame | undefined {
        const frames = this.histories.get(ownerId);
        if (!frames) return undefined;
        return frames.find((f) => f.tick >= now - span);
    }

    /**
     * Put the scene back to how it was `span` ticks ago (or as far back as the history reaches).
     * `always` lists entities that are put back even if they are other players in a world without PvP.
     */
    apply(owner: Player, span: number, radius: number, always: Entity[] = [], now = system.currentTick): RewindResult | undefined {
        const frame = this.frameFor(owner.id, span, now);
        if (!frame || frame.dimension !== owner.dimension.id) return undefined;
        const pvp = pvpEnabled();
        const moved: Entity[] = [];
        for (const m of frame.marks) {
            const e = m.entity;
            try {
                if (!e.isValid || e.dimension.id !== frame.dimension) continue;
                const h = e.getComponent("minecraft:health");
                if (!h || !(h.currentValue > 0)) continue; // the dead stay dead
                if (e.typeId === "minecraft:player" && e.id !== owner.id && !pvp && !always.some((a) => a.id === e.id)) continue;
                if (!freeze.isFrozen(e)) {
                    e.teleport(m.location, { rotation: m.rotation, keepVelocity: false });
                    if (e.typeId !== "minecraft:player") e.clearVelocity();
                }
                h.setCurrentValue(Math.max(1, Math.min(h.effectiveMax, m.health)));
                e.extinguishFire(false);
                moved.push(e);
            } catch {
                /* this one cannot be put back */
            }
        }
        const blocks = ledger.undoSince(owner.dimension, owner.location, radius, frame.tick, owner);
        this.histories.delete(owner.id); // one rewind per history: no chaining
        return { tick: frame.tick, moved, ...blocks };
    }
}

export const rewind = new Rewind();
