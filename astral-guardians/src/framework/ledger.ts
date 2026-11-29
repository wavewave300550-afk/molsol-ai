import {
    Block,
    BlockPermutation,
    Dimension,
    Entity,
    ItemStack,
    Player,
    Vector3,
    system,
    world,
} from "@minecraft/server";
import { CONFIG } from "../config.js";

/**
 * The block ledger: remembers blocks at the moment they are destroyed, so that a guardian can put
 * them back - and builds the short-lived cages of the "mended stone" block.
 *
 * Restoring must never create items. The rules that guarantee it:
 *
 *  1. A record stores what the block DROPPED (the item entities that appeared in its cell in the
 *     ticks around its destruction). Restoring the block takes exactly those items back - from the
 *     ground nearby first, then from the restorer's inventory. If they cannot be paid, the block
 *     stays broken. A block that dropped nothing costs nothing.
 *  2. A position can be restored once per break: when a restored block is broken again it leaves
 *     no record (otherwise ores could be mined for experience over and over).
 *  3. Blocks with contents or state the API cannot capture (chests, signs, spawners, beds, doors ...)
 *     are never recorded.
 *  4. Cage blocks drop nothing, are never recorded, remove themselves, and any item form of them
 *     that appears in the world is deleted.
 *
 * Records live in memory only: after a world restart there is nothing to restore (and nothing to exploit).
 */

export const CAGE_BLOCK = "astral:mended_stone";
const CAGE_COMPONENT = "astral:decay";

/** Ticks a record stays restorable. */
const RECORD_LIFETIME = 6000;
const MAX_RECORDS = 600;
const MAX_MARKS = 2048;
/** Ticks around the destruction in which appearing items count as the block's drops. */
const DROP_WINDOW = 3;
/** An item belongs to the record whose cell centre is within this distance (the cell itself, with a little slack). */
const DROP_REACH = 0.87;
/** How far from the block its pieces may lie on the ground and still be recalled. */
const PAY_RADIUS = 16;

/** Blocks whose contents or state would be lost, or that are not single ordinary blocks. */
const NEVER = new RegExp(
    [
        "^astral:", "air$", "water", "lava", "fire", "portal", "bedrock", "barrier", "border", "light_block", "structure", "jigsaw",
        "command", "allow$", "deny$", "chest", "barrel", "shulker", "hopper", "dropper", "dispenser", "furnace", "smoker",
        "brewing", "bed$", "door", "sign", "banner", "skull", "head$", "spawner", "vault", "trial", "lectern", "jukebox",
        "beehive", "bee_nest", "campfire", "bookshelf", "decorated_pot", "crafter", "beacon", "conduit", "cauldron",
        "flower_pot", "frame", "cake", "respawn_anchor", "piston", "moving", "sculk_", "budding", "double_plant", "tall_",
        "infested", "suspicious", "egg$", "tnt",
    ].join("|"),
);

/** A single ordinary block: no contents, no state the API cannot capture, not technical. */
export function isPlainBlock(typeId: string): boolean {
    return !NEVER.test(typeId);
}

export interface Drop {
    typeId: string;
    amount: number;
}

export interface BlockRecord {
    readonly key: string;
    readonly dimension: Dimension;
    /** Integer block position. */
    readonly location: Vector3;
    readonly permutation: BlockPermutation;
    readonly typeId: string;
    readonly tick: number;
    readonly drops: Drop[];
    /** Set when the destroyed block had itself been placed by a player at this tick (see `undoSince`). */
    readonly placedAt?: number;
}

interface Placement {
    dimension: Dimension;
    location: Vector3;
    typeId: string;
    tick: number;
}

/** How long a placement is remembered (a little more than the longest rewind). */
const PLACEMENT_LIFETIME = 700;

/** Where the pieces of a block will come from. */
interface Payment {
    ground: Array<{ entity: Entity; stack: ItemStack; take: number }>;
    pockets: Array<{ slot: number; take: number }>;
    /** World positions the pieces fly from (for effects). */
    sources: Vector3[];
}

interface RecentItem {
    tick: number;
    dimension: string;
    location: Vector3;
    typeId: string;
    amount: number;
}

interface CageCell {
    dimension: Dimension;
    location: Vector3;
    original: BlockPermutation | undefined;
    expires: number;
    group: number;
}

export interface CageHandle {
    /** Cells that were actually filled. */
    cells: Vector3[];
}

function cellKey(dim: Dimension | string, x: number, y: number, z: number): string {
    return `${typeof dim === "string" ? dim : dim.id}|${x}|${y}|${z}`;
}

function center(loc: Vector3): Vector3 {
    return { x: loc.x + 0.5, y: loc.y + 0.5, z: loc.z + 0.5 };
}

function dist(a: Vector3, b: Vector3): number {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

class Ledger {
    private started = false;
    private readonly records = new Map<string, BlockRecord>();
    /** Positions restored by the ledger -> type put there. Breaking such a block leaves no record. */
    private readonly marks = new Map<string, string>();
    private recent: RecentItem[] = [];
    /** Blocks players put down recently, so that a rewind can take them up again. */
    private readonly placements = new Map<string, Placement>();
    private readonly cage = new Map<string, CageCell>();
    private readonly dissolve = new Map<number, (cells: Vector3[], dim: Dimension) => void>();
    private nextGroup = 1;

    /** Subscribe to the world. Safe to call more than once, and during script load. */
    start(): void {
        if (this.started) return;
        this.started = true;

        system.beforeEvents.startup.subscribe((ev) => {
            // A cage block the script has lost track of (world restart, unloaded chunk) removes itself.
            ev.blockComponentRegistry.registerCustomComponent(CAGE_COMPONENT, {
                onTick: (e) => {
                    try {
                        const b = e.block;
                        if (b.typeId !== CAGE_BLOCK) return;
                        if (this.cage.has(cellKey(b.dimension, b.location.x, b.location.y, b.location.z))) return;
                        b.setType("minecraft:air");
                    } catch {
                        /* chunk went away */
                    }
                },
            });
        });

        world.afterEvents.playerBreakBlock.subscribe((ev) => {
            this.note(ev.block, ev.brokenBlockPermutation);
        });
        world.afterEvents.blockExplode.subscribe((ev) => {
            this.note(ev.block, ev.explodedBlockPermutation);
        });
        world.afterEvents.playerPlaceBlock.subscribe((ev) => {
            try {
                const b = ev.block;
                const typeId = b.typeId;
                const key = cellKey(b.dimension, b.location.x, b.location.y, b.location.z);
                this.placements.delete(key);
                if (NEVER.test(typeId)) return;
                this.placements.set(key, { dimension: b.dimension, location: { ...b.location }, typeId, tick: system.currentTick });
            } catch {
                /* unloaded */
            }
        });
        world.afterEvents.entitySpawn.subscribe((ev) => {
            const e = ev.entity;
            try {
                if (!e.isValid || e.typeId !== "minecraft:item") return;
                const stack = e.getComponent("minecraft:item")?.itemStack;
                if (!stack) return;
                if (stack.typeId === CAGE_BLOCK) {
                    e.remove(); // rule 4
                    return;
                }
                this.noteItem(e.dimension.id, e.location, stack.typeId, stack.amount);
            } catch {
                /* the item was gone before it could be read */
            }
        });
        system.runInterval(() => this.tick(system.currentTick), 1);
    }

    // ---------------------------------------------------------------- recording

    private note(block: Block, before: BlockPermutation): void {
        try {
            const typeId = before.type.id;
            const l = block.location;
            const key = cellKey(block.dimension, l.x, l.y, l.z);
            const now = system.currentTick;
            this.cage.delete(key);
            const placed = this.placements.get(key);
            this.placements.delete(key);
            if (this.marks.get(key) === typeId) {
                this.marks.delete(key); // rule 2
                this.records.delete(key);
                return;
            }
            this.marks.delete(key);
            if (NEVER.test(typeId)) {
                this.records.delete(key);
                return;
            }
            const rec: BlockRecord = {
                key,
                dimension: block.dimension,
                location: { x: l.x, y: l.y, z: l.z },
                permutation: before,
                typeId,
                tick: now,
                drops: [],
                placedAt: placed && placed.typeId === typeId ? placed.tick : undefined,
            };
            this.records.delete(key); // re-insert at the end: the map doubles as an age queue
            this.records.set(key, rec);
            // items that appeared just before the block event reached us
            const c = center(rec.location);
            this.recent = this.recent.filter((it) => {
                if (now - it.tick > DROP_WINDOW) return false;
                if (it.dimension !== rec.dimension.id || dist(it.location, c) > DROP_REACH) return true;
                if (this.nearestFresh(it.dimension, it.location, now) !== rec) return true;
                addDrop(rec, it.typeId, it.amount);
                return false;
            });
            if (this.records.size > MAX_RECORDS) {
                const oldest = this.records.keys().next().value;
                if (oldest !== undefined) this.records.delete(oldest);
            }
        } catch (e) {
            if (CONFIG.debug) console.warn(`[astral] ledger could not record a block: ${e}`);
        }
    }

    private noteItem(dimension: string, location: Vector3, typeId: string, amount: number): void {
        const now = system.currentTick;
        const rec = this.nearestFresh(dimension, location, now);
        if (rec) addDrop(rec, typeId, amount);
        else this.recent.push({ tick: now, dimension, location: { x: location.x, y: location.y, z: location.z }, typeId, amount });
    }

    /** The record destroyed in the last few ticks whose cell this point belongs to. */
    private nearestFresh(dimension: string, p: Vector3, now: number): BlockRecord | undefined {
        let best: BlockRecord | undefined;
        let bestD = DROP_REACH;
        const bx = Math.floor(p.x);
        const by = Math.floor(p.y);
        const bz = Math.floor(p.z);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const rec = this.records.get(cellKey(dimension, bx + dx, by + dy, bz + dz));
                    if (!rec || now - rec.tick > DROP_WINDOW) continue;
                    const d = dist(center(rec.location), p);
                    if (d <= bestD) {
                        best = rec;
                        bestD = d;
                    }
                }
            }
        }
        return best;
    }

    // ---------------------------------------------------------------- queries

    /** Restorable records within `radius` of a point, most recently destroyed first. */
    nearby(dim: Dimension, at: Vector3, radius: number, max = 32): BlockRecord[] {
        const now = system.currentTick;
        const out: BlockRecord[] = [];
        for (const rec of this.records.values()) {
            if (rec.dimension.id !== dim.id || now - rec.tick > RECORD_LIFETIME) continue;
            if (dist(center(rec.location), at) <= radius) out.push(rec);
        }
        out.sort((a, b) => b.tick - a.tick);
        return out.slice(0, max);
    }

    get size(): number {
        return this.records.size;
    }

    /** Is the cell free to take its block back? */
    private free(rec: BlockRecord): Block | undefined {
        try {
            const b = rec.dimension.getBlock(rec.location);
            if (b && b.isValid && (b.isAir || b.isLiquid)) return b;
        } catch {
            /* unloaded */
        }
        return undefined;
    }

    /** Work out where the block's pieces would come from. Undefined: they are not all available. */
    private plan(rec: BlockRecord, payer: Player | undefined): Payment | undefined {
        const pay: Payment = { ground: [], pockets: [], sources: [] };
        if (rec.drops.length === 0) return pay;
        let items: Entity[] = [];
        try {
            items = rec.dimension.getEntities({ type: "minecraft:item", location: center(rec.location), maxDistance: PAY_RADIUS });
        } catch {
            items = [];
        }
        const container = payer && payer.isValid ? payer.getComponent("minecraft:inventory")?.container : undefined;
        const taken = new Map<string, number>(); // entity id / slot -> amount already promised
        for (const drop of rec.drops) {
            let need = drop.amount;
            for (const e of items) {
                if (need <= 0) break;
                let stack: ItemStack | undefined;
                try {
                    stack = e.isValid ? e.getComponent("minecraft:item")?.itemStack : undefined;
                } catch {
                    stack = undefined;
                }
                if (!stack || stack.typeId !== drop.typeId) continue;
                const left = stack.amount - (taken.get(e.id) ?? 0);
                if (left <= 0) continue;
                const take = Math.min(left, need);
                taken.set(e.id, (taken.get(e.id) ?? 0) + take);
                pay.ground.push({ entity: e, stack, take });
                pay.sources.push({ ...e.location });
                need -= take;
            }
            if (need > 0 && container && payer) {
                let fromPocket = false;
                for (let slot = 0; slot < container.size && need > 0; slot++) {
                    const stack = container.getItem(slot);
                    if (!stack || stack.typeId !== drop.typeId) continue;
                    const id = `slot${slot}`;
                    const left = stack.amount - (taken.get(id) ?? 0);
                    if (left <= 0) continue;
                    const take = Math.min(left, need);
                    taken.set(id, (taken.get(id) ?? 0) + take);
                    pay.pockets.push({ slot, take });
                    need -= take;
                    fromPocket = true;
                }
                if (fromPocket) {
                    const l = payer.location;
                    pay.sources.push({ x: l.x, y: l.y + 1, z: l.z });
                }
            }
            if (need > 0) return undefined;
        }
        return pay;
    }

    /** Could this block be restored right now? Returns where its pieces would fly from. */
    preview(rec: BlockRecord, payer: Player | undefined): Vector3[] | undefined {
        if (this.records.get(rec.key) !== rec || !this.free(rec)) return undefined;
        return this.plan(rec, payer)?.sources;
    }

    /** Take the pieces. All or nothing. */
    private collect(rec: BlockRecord, payer: Player | undefined): Vector3[] | undefined {
        const pay = this.plan(rec, payer);
        if (!pay) return undefined;
        // merge the takes per entity, then replace each stack by what is left of it
        const perEntity = new Map<string, { entity: Entity; stack: ItemStack; take: number }>();
        for (const g of pay.ground) {
            const cur = perEntity.get(g.entity.id);
            if (cur) cur.take += g.take;
            else perEntity.set(g.entity.id, { ...g });
        }
        for (const g of perEntity.values()) {
            const where = { ...g.entity.location };
            const rest = g.stack.amount - g.take;
            g.entity.remove();
            if (rest > 0) {
                const left = g.stack.clone();
                left.amount = rest;
                rec.dimension.spawnItem(left, where);
            }
        }
        if (pay.pockets.length > 0 && payer) {
            const container = payer.getComponent("minecraft:inventory")?.container;
            if (container) {
                const perSlot = new Map<number, number>();
                for (const p of pay.pockets) perSlot.set(p.slot, (perSlot.get(p.slot) ?? 0) + p.take);
                for (const [slot, take] of perSlot) {
                    const stack = container.getItem(slot);
                    if (!stack) continue;
                    if (stack.amount <= take) container.setItem(slot, undefined);
                    else {
                        stack.amount -= take;
                        container.setItem(slot, stack);
                    }
                }
            }
        }
        return pay.sources;
    }

    /**
     * Put a destroyed block back, taking its pieces from the ground or from `payer`.
     * Returns the positions the pieces came from, or undefined if it could not be done.
     */
    restore(rec: BlockRecord, payer: Player | undefined): Vector3[] | undefined {
        if (this.records.get(rec.key) !== rec) return undefined;
        const block = this.free(rec);
        if (!block) {
            this.records.delete(rec.key); // something else stands there now
            return undefined;
        }
        try {
            const sources = this.collect(rec, payer);
            if (!sources) return undefined;
            block.setPermutation(rec.permutation);
            this.records.delete(rec.key);
            this.mark(rec.key, rec.typeId);
            return sources;
        } catch (e) {
            if (CONFIG.debug) console.warn(`[astral] ledger could not restore a block: ${e}`);
            return undefined;
        }
    }

    /**
     * Take a block's pieces now and hand the record over to the caller, who must finish with
     * `place` (the pieces are in flight). Returns the positions they came from.
     */
    claim(rec: BlockRecord, payer: Player | undefined): Vector3[] | undefined {
        if (this.records.get(rec.key) !== rec || !this.free(rec)) return undefined;
        try {
            const sources = this.collect(rec, payer);
            if (!sources) return undefined;
            this.records.delete(rec.key);
            return sources;
        } catch {
            return undefined;
        }
    }

    /** Finish a claimed record. If the cell has been taken meanwhile, the pieces drop there instead. */
    place(rec: BlockRecord): boolean {
        try {
            const block = this.free(rec);
            if (block) {
                block.setPermutation(rec.permutation);
                this.mark(rec.key, rec.typeId);
                return true;
            }
            for (const d of rec.drops) rec.dimension.spawnItem(new ItemStack(d.typeId, d.amount), center(rec.location));
        } catch (e) {
            if (CONFIG.debug) console.warn(`[astral] ledger could not place a block: ${e}`);
        }
        return false;
    }

    /**
     * Undo what happened to the blocks around a point since `since`: blocks players placed are taken
     * up again (and handed back as items), blocks that were destroyed are restored under the usual
     * rule - their drops are taken back, or they stay broken. A block that was both placed and
     * destroyed inside the window is left as it is: gone, with its item wherever it went.
     */
    undoSince(dim: Dimension, at: Vector3, radius: number, since: number, payer: Player | undefined): { restored: number; removed: number; unpaid: number } {
        const out = { restored: 0, removed: 0, unpaid: 0 };
        for (const [key, p] of [...this.placements]) {
            if (p.tick < since || p.dimension.id !== dim.id || dist(center(p.location), at) > radius) continue;
            try {
                const b = dim.getBlock(p.location);
                if (!b || !b.isValid || b.typeId !== p.typeId) continue;
                const stack = b.getItemStack(1);
                if (!stack) continue; // cannot be handed back: leave it standing rather than lose it
                b.setType("minecraft:air");
                dim.spawnItem(stack, center(p.location));
                this.placements.delete(key);
                out.removed++;
            } catch {
                /* unloaded: leave it */
            }
        }
        for (const rec of [...this.records.values()]) {
            if (rec.tick < since || rec.dimension.id !== dim.id || dist(center(rec.location), at) > radius) continue;
            if (rec.placedAt !== undefined && rec.placedAt >= since) continue;
            if (this.restore(rec, payer)) out.restored++;
            else out.unpaid++;
        }
        return out;
    }

    private mark(key: string, typeId: string): void {
        this.marks.delete(key);
        this.marks.set(key, typeId);
        if (this.marks.size > MAX_MARKS) {
            const oldest = this.marks.keys().next().value;
            if (oldest !== undefined) this.marks.delete(oldest);
        }
    }

    // ---------------------------------------------------------------- cages

    /**
     * Fill the given cells with cage blocks for `lifetime` ticks. Only air and liquid are replaced,
     * and what was there comes back afterwards. `onDissolve` runs once, when the cage is removed.
     */
    buildCage(dim: Dimension, cells: Vector3[], lifetime: number, group: number): Vector3[] {
        const placed: Vector3[] = [];
        const expires = system.currentTick + Math.max(1, Math.floor(lifetime));
        for (const c of cells) {
            const key = cellKey(dim, c.x, c.y, c.z);
            if (this.cage.has(key)) continue;
            try {
                const b = dim.getBlock(c);
                if (!b || !b.isValid || !(b.isAir || b.isLiquid)) continue;
                const original = b.isAir ? undefined : b.permutation;
                this.records.delete(key);
                b.setType(CAGE_BLOCK);
                this.cage.set(key, { dimension: dim, location: { x: c.x, y: c.y, z: c.z }, original, expires, group });
                placed.push({ x: c.x, y: c.y, z: c.z });
            } catch {
                /* unloaded or outside the world */
            }
        }
        return placed;
    }

    /** Reserve an id for one cage; `onDissolve` is told which cells are removed when it expires. */
    newCage(onDissolve?: (cells: Vector3[], dim: Dimension) => void): number {
        const id = this.nextGroup++;
        if (onDissolve) this.dissolve.set(id, onDissolve);
        return id;
    }

    get cageSize(): number {
        return this.cage.size;
    }

    // ---------------------------------------------------------------- upkeep

    private tick(now: number): void {
        if (this.cage.size > 0) {
            const gone = new Map<number, { cells: Vector3[]; dim: Dimension }>();
            for (const [key, cell] of this.cage) {
                if (now < cell.expires) continue;
                try {
                    const b = cell.dimension.getBlock(cell.location);
                    if (!b || !b.isValid) continue; // not loaded: try again later (the block also removes itself)
                    if (b.typeId === CAGE_BLOCK) {
                        if (cell.original) b.setPermutation(cell.original);
                        else b.setType("minecraft:air");
                        const g = gone.get(cell.group) ?? { cells: [], dim: cell.dimension };
                        g.cells.push(cell.location);
                        gone.set(cell.group, g);
                    }
                    this.cage.delete(key);
                } catch {
                    /* try again next tick */
                }
            }
            for (const [group, g] of gone) {
                const fn = this.dissolve.get(group);
                this.dissolve.delete(group);
                try {
                    fn?.(g.cells, g.dim);
                } catch (e) {
                    console.warn(`[astral] cage callback failed: ${e}`);
                }
            }
        }
        if (now % 100 === 0) {
            for (const [key, rec] of this.records) if (now - rec.tick > RECORD_LIFETIME) this.records.delete(key);
            for (const [key, p] of this.placements) if (now - p.tick > PLACEMENT_LIFETIME) this.placements.delete(key);
            this.recent = this.recent.filter((it) => now - it.tick <= DROP_WINDOW);
        } else if (this.recent.length > 64) {
            this.recent = this.recent.filter((it) => now - it.tick <= DROP_WINDOW);
        }
    }
}

function addDrop(rec: BlockRecord, typeId: string, amount: number): void {
    const d = rec.drops.find((x) => x.typeId === typeId);
    if (d) d.amount += amount;
    else rec.drops.push({ typeId, amount });
}

export const ledger = new Ledger();
