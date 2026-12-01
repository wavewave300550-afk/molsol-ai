import { Player, system } from "@minecraft/server";
import { clearCooldowns } from "../core/cooldowns.js";
import { countItem, DIAMOND, EMERALD, isCreative, takeItem } from "../core/economy.js";
import { flash, playerSound, S, title } from "../core/fx.js";
import { getData, resetData, touch } from "../core/playerData.js";
import { elementInfo, MAX_STAGE, rankOf, STAGE_NAMES, STAGE_NUMERALS } from "../elements/catalog.js";
import { getElement, isImplemented } from "../elements/registry.js";
import { ElementInfo } from "../elements/types.js";
import { giveArts, removeArts } from "./arts.js";

export interface ActionResult {
  ok: boolean;
  message: string;
}

const fail = (message: string): ActionResult => ({ ok: false, message });

/** Damage multiplier for an evolution stage (+12% per stage). */
export function powerFor(stage: number): number {
  return 1 + 0.12 * (stage - 1);
}

/** Cooldown multiplier for an evolution stage (-6% per stage). */
export function cooldownScaleFor(stage: number): number {
  return 1 - 0.06 * (stage - 1);
}

export function evolveCost(el: ElementInfo, currentStage: number): number | undefined {
  if (currentStage >= MAX_STAGE) return undefined;
  return rankOf(el.rank).evolveCosts[currentStage - 1];
}

export function purchaseCost(el: ElementInfo): number {
  return rankOf(el.rank).purchaseCost;
}

export function fusionCost(el: ElementInfo): number {
  return rankOf(el.rank).fusionCost;
}

function celebrate(player: Player, headline: string, sub: string, sound: string): void {
  playerSound(player, sound);
  title(player, headline, sub, 40);
  flash(player, 1.0, 0.75, 0.35, 0.05, 0.6);
}

function grant(player: Player, el: ElementInfo): void {
  const data = getData(player);
  data.owned[el.id] = { stage: 1, since: system.currentTick };
  data.charge[el.id] = data.charge[el.id] ?? 0;
  data.active = el.id;
  touch(player, true);
  giveArts(player);
}

export function claimStarter(player: Player, id: string): ActionResult {
  const data = getData(player);
  const el = elementInfo(id);
  if (!el || el.acquire.kind !== "starter") return fail("§cThat is not a starter element.");
  if (data.starter) return fail("§7You already awakened your starter element.");
  if (!isImplemented(id)) return fail(`§8${el.name} is still sealed. It awakens in a future update.`);
  data.starter = id;
  grant(player, el);
  celebrate(player, `${el.color}§l${el.name.toUpperCase()}`, "§7has awakened within you", S.uiUnlock);
  return { ok: true, message: `§aYou awakened ${el.color}${el.name}§a! Your arts are on your hotbar.` };
}

export function purchase(player: Player, id: string): ActionResult {
  const data = getData(player);
  const el = elementInfo(id);
  if (!el) return fail("§cUnknown element.");
  if (data.owned[id]) return fail(`§7You already wield ${el.name}.`);
  if (el.acquire.kind === "fusion") return fail(`§7${el.name} can only be created at the Fusion Altar.`);
  if (el.acquire.kind === "starter" && !data.starter) return fail("§7Choose your free starter element first.");
  if (!isImplemented(id)) return fail(`§8${el.name} is still sealed. It awakens in a future update.`);
  const cost = purchaseCost(el);
  if (!isCreative(player) && !takeItem(player, DIAMOND, cost)) {
    return fail(`§cYou need §b${cost} Diamonds§c (you have ${countItem(player, DIAMOND)}).`);
  }
  data.stats.purchases++;
  grant(player, el);
  celebrate(player, `${el.color}§l${el.name.toUpperCase()}`, "§7purchased and attuned", S.uiUnlock);
  return { ok: true, message: `§aAttuned ${el.color}${el.name}§a.` };
}

export function evolve(player: Player, id: string): ActionResult {
  const data = getData(player);
  const el = elementInfo(id);
  const owned = data.owned[id];
  if (!el || !owned) return fail("§cYou do not wield that element.");
  const cost = evolveCost(el, owned.stage);
  if (cost === undefined) return fail(`§7${el.name} is already ${STAGE_NAMES[MAX_STAGE - 1]}.`);
  if (!isCreative(player) && !takeItem(player, DIAMOND, cost)) {
    return fail(`§cEvolving needs §b${cost} Diamonds§c (you have ${countItem(player, DIAMOND)}).`);
  }
  owned.stage++;
  data.stats.evolutions++;
  touch(player, true);
  if (data.active === id) giveArts(player);
  const n = STAGE_NUMERALS[owned.stage - 1];
  celebrate(player, `${el.color}§l${el.name.toUpperCase()} ${n}`, `§7${STAGE_NAMES[owned.stage - 1]}`, S.uiEvolve);
  return { ok: true, message: `§a${el.name} evolved to Stage ${n} (${STAGE_NAMES[owned.stage - 1]}).` };
}

export function fuse(player: Player, id: string): ActionResult {
  const data = getData(player);
  const el = elementInfo(id);
  if (!el || el.acquire.kind !== "fusion") return fail("§cThat element cannot be fused.");
  if (data.owned[id]) return fail(`§7You already wield ${el.name}.`);
  const [a, b] = el.acquire.recipe;
  const ea = elementInfo(a);
  const eb = elementInfo(b);
  if (!data.owned[a] || !data.owned[b]) {
    return fail(`§7Fusing ${el.name} requires ${ea?.color ?? ""}${ea?.name ?? a}§7 + ${eb?.color ?? ""}${eb?.name ?? b}§7.`);
  }
  if (!isImplemented(id)) return fail(`§8${el.name} is still sealed. It awakens in a future update.`);
  const cost = fusionCost(el);
  if (!isCreative(player) && !takeItem(player, EMERALD, cost)) {
    return fail(`§cFusion needs §a${cost} Emeralds§c (you have ${countItem(player, EMERALD)}).`);
  }
  data.stats.fusions++;
  grant(player, el);
  celebrate(player, `${el.color}§l${el.name.toUpperCase()}`, "§7born from fusion", S.uiEvolve);
  return { ok: true, message: `§aFused ${el.color}${el.name}§a.` };
}

export function setActive(player: Player, id: string): ActionResult {
  const data = getData(player);
  if (!data.owned[id] || !getElement(id)) return fail("§cYou do not wield that element.");
  data.active = id;
  touch(player, true);
  giveArts(player);
  return { ok: true, message: `§aActive element: ${elementInfo(id)?.name}.` };
}

export function resetProgress(player: Player): ActionResult {
  removeArts(player);
  clearCooldowns(player);
  resetData(player);
  return { ok: true, message: "§eYour Elemental Arts progress was reset. Open the Codex to choose again." };
}
