import { EntityComponentTypes, ItemLockMode, ItemStack } from "@minecraft/server";
import { ITEM } from "../core/constants.js";
import { STAGE_NAMES, STAGE_NUMERALS } from "../elements/catalog.js";
import { getElement, isArtItem } from "../elements/registry.js";
import { getData } from "../core/playerData.js";
/** Removes every art item from the player's inventory. */
export function removeArts(player) {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv)
        return;
    for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it && isArtItem(it.typeId))
            inv.setItem(i, undefined);
    }
}
/**
 * Gives the five art items of the active element. They are locked to the
 * inventory (cannot be dropped or stored) and kept on death, so a player can
 * arrange them freely on the hotbar without ever losing them.
 */
export function giveArts(player) {
    const data = getData(player);
    const mod = getElement(data.active);
    const owned = mod ? data.owned[mod.info.id] : undefined;
    if (!mod || !owned)
        return 0;
    removeArts(player);
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv)
        return 0;
    let given = 0;
    for (const ab of [...mod.abilities].sort((a, b) => a.slot - b.slot)) {
        const stack = new ItemStack(ab.itemId, 1);
        stack.lockMode = ItemLockMode.inventory;
        stack.keepOnDeath = true;
        stack.setLore([
            ...ab.details,
            "",
            `§8${mod.info.name} · Stage ${STAGE_NUMERALS[owned.stage - 1]} (${STAGE_NAMES[owned.stage - 1]})`,
        ]);
        const left = inv.addItem(stack);
        if (left) {
            try {
                player.dimension.spawnItem(left, player.location);
            }
            catch {
                /* unloaded */
            }
        }
        given++;
    }
    return given;
}
export function hasCodex(player) {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv)
        return false;
    for (let i = 0; i < inv.size; i++)
        if (inv.getItem(i)?.typeId === ITEM.codex)
            return true;
    return false;
}
export function giveCodex(player) {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv)
        return;
    const codex = new ItemStack(ITEM.codex, 1);
    codex.keepOnDeath = true;
    codex.setLore(["§7Use to open the Codex:", "§7choose, evolve, purchase", "§7and fuse your elements."]);
    const left = inv.addItem(codex);
    if (left) {
        try {
            player.dimension.spawnItem(left, player.location);
        }
        catch {
            /* unloaded */
        }
    }
}
