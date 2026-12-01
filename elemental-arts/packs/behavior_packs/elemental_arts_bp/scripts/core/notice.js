import { system } from "@minecraft/server";
/** Short-lived messages above the hotbar that the cooldown bar must not overwrite. */
const noticeUntil = new Map();
export function notice(player, text, ticks = 30) {
    noticeUntil.set(player.id, system.currentTick + ticks);
    try {
        player.onScreenDisplay.setActionBar(text);
    }
    catch {
        /* player left */
    }
}
export function noticeActive(player) {
    return (noticeUntil.get(player.id) ?? 0) > system.currentTick;
}
export function forgetNotice(playerId) {
    noticeUntil.delete(playerId);
}
