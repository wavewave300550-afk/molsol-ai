import { EntityComponentTypes, Player, system, world } from "@minecraft/server";
import { isCreative } from "./economy.js";
import { playerSound, S } from "./fx.js";
import { notice } from "./notice.js";
import { getData, touch } from "./playerData.js";

export const FULL_CHARGE = 100;

/** Current ultimate charge (0..100) for the player's active element. */
export function getCharge(player: Player, elementId?: string): number {
  if (isCreative(player)) return FULL_CHARGE;
  const data = getData(player);
  const id = elementId ?? data.active;
  return id ? Math.min(FULL_CHARGE, data.charge[id] ?? 0) : 0;
}

export function addCharge(player: Player, amount: number): void {
  const data = getData(player);
  const id = data.active;
  if (!id || !data.owned[id] || amount <= 0) return;
  const before = data.charge[id] ?? 0;
  if (before >= FULL_CHARGE) return;
  const after = Math.min(FULL_CHARGE, before + amount);
  data.charge[id] = Math.round(after * 10) / 10;
  touch(player);
  if (after >= FULL_CHARGE && !isCreative(player)) {
    playerSound(player, S.ultReady);
    notice(player, "§6★ §e§lULTIMATE READY§r §6★", 40);
  }
}

export function consumeCharge(player: Player, elementId: string): void {
  const data = getData(player);
  data.charge[elementId] = 0;
  touch(player);
}

/** Taking hits and slow passive attunement also build charge. */
export function startChargeSources(): void {
  world.afterEvents.entityHurt.subscribe((ev) => {
    const p = ev.hurtEntity;
    if (p.typeId !== "minecraft:player" || ev.damage <= 0) return;
    addCharge(p as Player, Math.min(ev.damage, 10) * 1.2);
  });
  system.runInterval(() => {
    for (const p of world.getAllPlayers()) {
      const health = p.getComponent(EntityComponentTypes.Health);
      if (health && health.currentValue > 0) addCharge(p, 1);
    }
  }, 80);
}
