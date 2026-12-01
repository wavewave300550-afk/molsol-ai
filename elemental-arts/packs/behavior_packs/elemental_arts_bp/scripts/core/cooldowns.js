import { system } from "@minecraft/server";
/** Per-player cooldown clocks keyed by ability id (in-memory; resets on reload). */
const clocks = new Map();
function table(player) {
    let t = clocks.get(player.id);
    if (!t) {
        t = new Map();
        clocks.set(player.id, t);
    }
    return t;
}
/** Remaining ticks before `key` is ready (0 when ready). */
export function remaining(player, key) {
    const ready = table(player).get(key) ?? 0;
    return Math.max(0, ready - system.currentTick);
}
export function startCooldown(player, key, ticks, itemCategory) {
    table(player).set(key, system.currentTick + ticks);
    if (itemCategory) {
        try {
            // Drives the native radial cooldown overlay on the hotbar icon.
            player.startItemCooldown(itemCategory, ticks);
        }
        catch {
            /* item category not registered */
        }
    }
}
export function clearCooldowns(player) {
    clocks.delete(player.id);
}
export function forgetCooldowns(playerId) {
    clocks.delete(playerId);
}
