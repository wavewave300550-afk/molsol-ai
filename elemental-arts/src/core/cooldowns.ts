import { Player, system } from "@minecraft/server";

/** Per-player cooldown clocks keyed by ability id (in-memory; resets on reload). */
const clocks = new Map<string, Map<string, number>>();

function table(player: Player): Map<string, number> {
  let t = clocks.get(player.id);
  if (!t) {
    t = new Map();
    clocks.set(player.id, t);
  }
  return t;
}

/** Remaining ticks before `key` is ready (0 when ready). */
export function remaining(player: Player, key: string): number {
  const ready = table(player).get(key) ?? 0;
  return Math.max(0, ready - system.currentTick);
}

export function startCooldown(player: Player, key: string, ticks: number, itemCategory?: string): void {
  table(player).set(key, system.currentTick + ticks);
  if (itemCategory) {
    try {
      // Drives the native radial cooldown overlay on the hotbar icon.
      player.startItemCooldown(itemCategory, ticks);
    } catch {
      /* item category not registered */
    }
  }
}

export function clearCooldowns(player: Player): void {
  clocks.delete(player.id);
}

export function forgetCooldowns(playerId: string): void {
  clocks.delete(playerId);
}
