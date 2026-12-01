import { Player, system } from "@minecraft/server";

/** Short-lived messages above the hotbar that the cooldown bar must not overwrite. */
const noticeUntil = new Map<string, number>();

export function notice(player: Player, text: string, ticks = 30): void {
  noticeUntil.set(player.id, system.currentTick + ticks);
  try {
    player.onScreenDisplay.setActionBar(text);
  } catch {
    /* player left */
  }
}

export function noticeActive(player: Player): boolean {
  return (noticeUntil.get(player.id) ?? 0) > system.currentTick;
}

export function forgetNotice(playerId: string): void {
  noticeUntil.delete(playerId);
}
