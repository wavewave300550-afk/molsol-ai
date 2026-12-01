import { Player, system, world } from "@minecraft/server";
import { consumeCharge, FULL_CHARGE, getCharge } from "../core/charge.js";
import { ITEM } from "../core/constants.js";
import { remaining, startCooldown } from "../core/cooldowns.js";
import { isCreative } from "../core/economy.js";
import { playerSound, S } from "../core/fx.js";
import { notice } from "../core/notice.js";
import { getData, touch } from "../core/playerData.js";
import { scheduler } from "../core/scheduler.js";
import { abilityForItem, isArtItem } from "../elements/registry.js";
import { AbilityDef, CastContext } from "../elements/types.js";
import { bumpHud } from "./hud.js";
import { cooldownScaleFor, powerFor } from "./progression.js";

/** Minimum gap between any two casts (also de-duplicates touch input events). */
const GLOBAL_COOLDOWN = 6;
/** How long an ultimate locks other arts while its choreography plays. */
const ULTIMATE_CHANNEL = 110;

const lastCast = new Map<string, number>();
const busyUntil = new Map<string, number>();
const lastDeny = new Map<string, number>();

type CodexOpener = (player: Player) => void;
let openCodex: CodexOpener = () => undefined;
const lastCodex = new Map<string, number>();

export function setCodexOpener(fn: CodexOpener): void {
  openCodex = fn;
}

function deny(player: Player, text: string, withSound = true): void {
  const now = system.currentTick;
  if ((lastDeny.get(player.id) ?? -99) + 8 > now) return;
  lastDeny.set(player.id, now);
  notice(player, text, 30);
  if (withSound) playerSound(player, S.uiDeny, 0.6);
}

export function cooldownTicks(player: Player, ability: AbilityDef, stage: number): number {
  const base = ability.baseCooldown * cooldownScaleFor(stage);
  if (ability.ultimate && isCreative(player)) return 200;
  return Math.max(10, Math.round(base));
}

export function contextFor(player: Player, ability: AbilityDef, elementId: string): CastContext | undefined {
  const data = getData(player);
  const owned = data.owned[elementId];
  const mod = abilityForItem(ability.itemId)?.module;
  if (!owned || !mod) return undefined;
  return { player, element: mod.info, stage: owned.stage, power: powerFor(owned.stage) };
}

/** Central entry point for every art, from the hotbar or from the Codex. */
export function tryCast(player: Player, itemId: string): void {
  const found = abilityForItem(itemId);
  if (!found) return;
  const { module, ability } = found;
  const data = getData(player);
  const owned = data.owned[module.info.id];
  if (!owned) {
    deny(player, `§7You have not awakened ${module.info.color}${module.info.name}§7. Open the §6Elemental Codex§7.`);
    return;
  }
  if (data.active !== module.info.id) {
    data.active = module.info.id;
    touch(player);
  }
  const ctx: CastContext = { player, element: module.info, stage: owned.stage, power: powerFor(owned.stage) };
  const now = system.currentTick;
  if ((lastCast.get(player.id) ?? -99) + GLOBAL_COOLDOWN > now) return;
  if (ability.recast?.(ctx)) {
    lastCast.set(player.id, now);
    bumpHud(player);
    return;
  }
  if ((busyUntil.get(player.id) ?? 0) > now) {
    deny(player, "§6The earth is still answering your last call...", false);
    return;
  }
  const cd = remaining(player, ability.id);
  if (cd > 0) {
    deny(player, `§7${ability.name} §8· §f${(cd / 20).toFixed(1)}s`);
    return;
  }
  if (ability.ultimate) {
    const charge = getCharge(player, module.info.id);
    if (charge < FULL_CHARGE) {
      deny(player, `§6★ ${ability.name} §7needs full charge §8(§e${Math.floor(charge)}%§8) §7— land arts to charge`);
      return;
    }
  }
  const result = ability.cast(ctx);
  if (typeof result === "string") {
    deny(player, result);
    return;
  }
  lastCast.set(player.id, now);
  startCooldown(player, ability.id, cooldownTicks(player, ability, owned.stage), ability.cooldownCategory);
  if (ability.ultimate) {
    consumeCharge(player, module.info.id);
    busyUntil.set(player.id, now + ULTIMATE_CHANNEL);
    data.stats.ultimates++;
  }
  data.stats.casts++;
  touch(player);
  bumpHud(player, 80);
  scheduler.start(ability.id, result, player.id);
}

function handleItem(player: Player, itemId: string): void {
  if (itemId === ITEM.codex) {
    const now = system.currentTick;
    if ((lastCodex.get(player.id) ?? -99) + 10 > now) return;
    lastCodex.set(player.id, now);
    openCodex(player);
    return;
  }
  if (isArtItem(itemId)) tryCast(player, itemId);
}

export function startCasting(): void {
  // Use in the air (tap / right click / left trigger).
  world.afterEvents.itemUse.subscribe((ev) => handleItem(ev.source, ev.itemStack.typeId));
  // Use while pointing at a block: cancel the block interaction (no chests or
  // doors opening by accident) and cast instead.
  world.beforeEvents.playerInteractWithBlock.subscribe((ev) => {
    const id = ev.itemStack?.typeId;
    if (!id || (id !== ITEM.codex && !isArtItem(id))) return;
    ev.cancel = true;
    if (!ev.isFirstEvent) return;
    const player = ev.player;
    system.run(() => handleItem(player, id));
  });
  // Use while pointing at a mob: same treatment (no trading menus mid-fight).
  world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
    const id = ev.itemStack?.typeId;
    if (!id || (id !== ITEM.codex && !isArtItem(id))) return;
    ev.cancel = true;
    const player = ev.player;
    system.run(() => handleItem(player, id));
  });
  world.afterEvents.playerLeave.subscribe((ev) => {
    scheduler.cancelOwner(ev.playerId);
    lastCast.delete(ev.playerId);
    busyUntil.delete(ev.playerId);
  });
}
