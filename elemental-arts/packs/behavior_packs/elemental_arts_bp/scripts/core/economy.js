import { EntityComponentTypes } from "@minecraft/server";
export const DIAMOND = "minecraft:diamond";
export const EMERALD = "minecraft:emerald";
function container(player) {
    return player.getComponent(EntityComponentTypes.Inventory)?.container;
}
export function countItem(player, typeId) {
    const inv = container(player);
    if (!inv)
        return 0;
    let n = 0;
    for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it && it.typeId === typeId)
            n += it.amount;
    }
    return n;
}
/** Removes `amount` items if the player has enough; returns success. */
export function takeItem(player, typeId, amount) {
    if (amount <= 0)
        return true;
    const inv = container(player);
    if (!inv || countItem(player, typeId) < amount)
        return false;
    let left = amount;
    for (let i = 0; i < inv.size && left > 0; i++) {
        const it = inv.getItem(i);
        if (!it || it.typeId !== typeId)
            continue;
        const use = Math.min(left, it.amount);
        left -= use;
        if (use >= it.amount)
            inv.setItem(i, undefined);
        else {
            it.amount -= use;
            inv.setItem(i, it);
        }
    }
    return left === 0;
}
/** Ignores costs for creative-mode players (handy for building and testing). */
export function isCreative(player) {
    try {
        return String(player.getGameMode()).toLowerCase() === "creative";
    }
    catch {
        return false;
    }
}
