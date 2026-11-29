import { Block, BlockPermutation, Dimension, ItemStack, Vector3, system, world } from "@minecraft/server";
import { isPlainBlock } from "./ledger.js";

/**
 * Blocks on loan. An ability may take a block out of the world for a while (to turn it into a
 * creature, say) - and every block taken must come back exactly once: as itself if its place is
 * still free, as its own item if something has been built there meanwhile. Nothing is ever
 * created that was not there before, and nothing is lost: open loans are written to a world
 * dynamic property, so a block borrowed just before the world closes is returned when it opens.
 */

const KEY = "astral:loans";

export interface Loan {
    readonly id: number;
    readonly dimension: Dimension;
    readonly location: Vector3;
    readonly permutation: BlockPermutation;
    readonly item: ItemStack;
}

interface Saved {
    d: string;
    x: number;
    y: number;
    z: number;
    t: string;
    s: Record<string, string | number | boolean>;
}

const loans = new Map<number, Loan>();
/** Loans that could not be settled yet (their chunk is not loaded, or they come from an earlier session). */
let pending: Saved[] = [];
let nextId = 1;
let started = false;

function toSaved(l: Loan): Saved {
    return { d: l.dimension.id, x: l.location.x, y: l.location.y, z: l.location.z, t: l.permutation.type.id, s: l.permutation.getAllStates() };
}

function save(): void {
    try {
        const all = [...pending, ...[...loans.values()].map(toSaved)];
        world.setDynamicProperty(KEY, all.length > 0 ? JSON.stringify(all) : undefined);
    } catch {
        /* too early, or too large: the loans are still tracked in memory */
    }
}

function center(l: Vector3): Vector3 {
    return { x: l.x + 0.5, y: l.y + 0.5, z: l.z + 0.5 };
}

/** How many blocks are out on loan right now. */
export function loansOut(): number {
    return loans.size;
}

/** Take a plain block out of the world. Undefined: this block cannot be borrowed. */
export function borrowBlock(block: Block): Loan | undefined {
    try {
        if (!block.isValid || block.isAir || block.isLiquid || !isPlainBlock(block.typeId)) return undefined;
        const item = block.getItemStack(1);
        if (!item) return undefined; // it could not be handed back as an item, so it is not taken
        const loan: Loan = { id: nextId++, dimension: block.dimension, location: { ...block.location }, permutation: block.permutation, item };
        block.setType("minecraft:air");
        loans.set(loan.id, loan);
        save();
        return loan;
    } catch {
        return undefined;
    }
}

/** Put a borrowed block back. Safe to call more than once: only the first call does anything. */
export function returnBlock(loan: Loan): boolean {
    if (!loans.delete(loan.id)) return false;
    try {
        const b = loan.dimension.getBlock(loan.location);
        if (!b || !b.isValid) pending.push(toSaved(loan));
        else if (b.isAir || b.isLiquid) b.setPermutation(loan.permutation);
        else loan.dimension.spawnItem(loan.item, center(loan.location)); // its place is taken: it comes back as an item
    } catch {
        pending.push(toSaved(loan));
    }
    save();
    return true;
}

function settlePending(): void {
    if (pending.length === 0) return;
    const left: Saved[] = [];
    for (const p of pending) {
        try {
            const dim = world.getDimension(p.d);
            const at = { x: p.x, y: p.y, z: p.z };
            const b = dim.getBlock(at);
            if (!b || !b.isValid) {
                left.push(p);
                continue;
            }
            if (b.isAir || b.isLiquid) b.setPermutation(BlockPermutation.resolve(p.t, p.s));
            else dim.spawnItem(new ItemStack(p.t, 1), center(at));
        } catch {
            /* a block type that no longer exists, or no item form: nothing sensible can be returned */
        }
    }
    const changed = left.length !== pending.length;
    pending = left;
    if (changed) save();
}

/** Call once at script load. Settles loans left open by an earlier session as their chunks load. */
export function startLoans(): void {
    if (started) return;
    started = true;
    world.afterEvents.worldLoad.subscribe(() => {
        try {
            const raw = world.getDynamicProperty(KEY);
            if (typeof raw === "string") pending = pending.concat(JSON.parse(raw) as Saved[]);
        } catch {
            /* unreadable: nothing to settle */
        }
        settlePending();
    });
    system.runInterval(settlePending, 100);
}
