import { Player, system } from "@minecraft/server";
import { ActionFormData, FormCancelationReason, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { FULL_CHARGE, getCharge } from "../core/charge.js";
import { remaining } from "../core/cooldowns.js";
import { countItem, DIAMOND, EMERALD, isCreative } from "../core/economy.js";
import { playerSound, S } from "../core/fx.js";
import { getData, touch } from "../core/playerData.js";
import { elementInfo, elementsOfRank, MAX_STAGE, RANKS, rankOf, STAGE_NAMES, STAGE_NUMERALS, starters } from "../elements/catalog.js";
import { getElement, isImplemented } from "../elements/registry.js";
import { AbilityDef, ElementInfo, RankDef } from "../elements/types.js";
import { giveArts } from "../systems/arts.js";
import { tryCast } from "../systems/casting.js";
import {
  ActionResult,
  claimStarter,
  cooldownScaleFor,
  evolve,
  evolveCost,
  fuse,
  fusionCost,
  powerFor,
  purchase,
  purchaseCost,
  resetProgress,
} from "../systems/progression.js";

type Shown<T> = T | undefined;

interface Showable<T> {
  show(player: Player): Promise<T>;
}

/** Shows a form, waiting politely while the player has chat or another screen open. */
async function present<T extends { canceled: boolean; cancelationReason?: FormCancelationReason }>(
  player: Player,
  form: Showable<T>,
): Promise<Shown<T>> {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (!player.isValid) return undefined;
    const res = await form.show(player);
    if (res.canceled && res.cancelationReason === FormCancelationReason.UserBusy) {
      await system.waitTicks(5);
      continue;
    }
    return res;
  }
  return undefined;
}

function report(player: Player, r: ActionResult): void {
  player.sendMessage(r.message);
  if (!r.ok) playerSound(player, S.uiDeny, 0.7);
}

function wallet(player: Player): string {
  return `§b◆ ${countItem(player, DIAMOND)} Diamonds   §a◆ ${countItem(player, EMERALD)} Emeralds`;
}

function rankLabel(r: RankDef): string {
  return `${r.color}${r.name}§r`;
}

function statusOf(player: Player, el: ElementInfo): string {
  const data = getData(player);
  const owned = data.owned[el.id];
  if (owned) return `§aOwned · Stage ${STAGE_NUMERALS[owned.stage - 1]}`;
  if (!isImplemented(el.id)) return "§8Sealed";
  return "§eAvailable";
}

function acquireText(el: ElementInfo): string {
  switch (el.acquire.kind) {
    case "starter":
      return `§fStarter element §7(free once, or §b${purchaseCost(el)} Diamonds§7 later)`;
    case "purchase":
      return `§fPurchase for §b${purchaseCost(el)} Diamonds`;
    case "fusion": {
      const [a, b] = el.acquire.recipe.map((id) => elementInfo(id));
      return `§fFusion: ${a?.color}${a?.name}§f + ${b?.color}${b?.name}§f · §a${fusionCost(el)} Emeralds`;
    }
  }
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

export function openCodex(player: Player): void {
  playerSound(player, S.uiOpen, 0.6);
  const data = getData(player);
  void (data.starter ? mainMenu(player) : starterMenu(player));
}

async function starterMenu(player: Player): Promise<void> {
  const list = starters();
  const form = new ActionFormData()
    .title("§l§6Awaken Your Element")
    .body(
      "§fEvery Elemental Artist begins with §eone free starter element§f.\n" +
        "§7More elements can later be §bpurchased with Diamonds§7 or §acreated by Fusion with Emeralds§7.\n\n" +
        "§8Earth and Water have awakened in this version; Wind, Fire and Plant are sealed until a future update.",
    );
  for (const el of list) {
    form.button(
      isImplemented(el.id) ? `${el.color}§l${el.name}§r\n§8${rankLabel(rankOf(el.rank))} · starter` : `§8${el.name}\n§8Sealed`,
      isImplemented(el.id) ? el.icon : "textures/ui/elemarts/orb_sealed",
    );
  }
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  const el = list[res.selection];
  if (!isImplemented(el.id)) {
    player.sendMessage(`§8${el.name} is still sealed. It awakens in a future update.`);
    playerSound(player, S.uiDeny, 0.7);
    return starterMenu(player);
  }
  const mod = getElement(el.id);
  const confirm = new MessageFormData()
    .title(`${el.color}§l${el.name}`)
    .body(
      `${el.color}${el.name}§r · ${rankLabel(rankOf(el.rank))}\n§7${el.theme}\n\n` +
        (mod?.abilities.map((a) => `${a.ultimate ? "§6★ " : "§e• "}${a.name}§7 — ${a.summary}`).join("\n") ?? "") +
        "\n\n§fAwaken this element as your free starter?",
    )
    .button1("§l§aAwaken")
    .button2("Back");
  const ok = await present(player, confirm);
  if (!ok || ok.canceled) return;
  if (ok.selection !== 0) return starterMenu(player);
  report(player, claimStarter(player, el.id));
}

async function mainMenu(player: Player): Promise<void> {
  const data = getData(player);
  const mod = getElement(data.active);
  if (!mod) return starterMenu(player);
  const el = mod.info;
  const owned = data.owned[el.id];
  const charge = getCharge(player, el.id);
  const cost = evolveCost(el, owned.stage);
  const form = new ActionFormData()
    .title("§l§6Elemental Codex")
    .body(
      `${el.color}§l${el.name}§r  ${rankLabel(rankOf(el.rank))} · Stage §f${STAGE_NUMERALS[owned.stage - 1]} §7(${STAGE_NAMES[owned.stage - 1]})\n` +
        `§6★ Ultimate charge: ${charge >= FULL_CHARGE ? "§e§lREADY" : `§e${Math.floor(charge)}%`}\n${wallet(player)}`,
    );
  const actions: (() => Promise<void> | void)[] = [];
  const add = (label: string, icon: string, fn: () => Promise<void> | void) => {
    form.button(label, icon);
    actions.push(fn);
  };
  add("§lArts\n§r§8Read and cast your arts", "textures/ui/elemarts/menu_arts", () => artsMenu(player));
  add("§lSummon Arts\n§r§8Put your arts on the hotbar", mod.abilities[0].icon, () => {
    const n = giveArts(player);
    player.sendMessage(`§aSummoned ${n} ${el.name} arts. §7Tap (or hold) an art in your hotbar to cast it.`);
    playerSound(player, S.uiOpen);
  });
  add(
    cost === undefined
      ? "§lEvolve\n§r§8Fully ascended"
      : `§lEvolve\n§r§8Stage ${STAGE_NUMERALS[owned.stage - 1]} → ${STAGE_NUMERALS[owned.stage]} · ${cost} Diamonds`,
    "textures/ui/elemarts/menu_evolve",
    () => evolveMenu(player, el.id),
  );
  add("§lElement Codex\n§r§844 elements · 8 ranks", "textures/ui/elemarts/menu_codex44", () => ranksMenu(player));
  add("§lDiamond Exchange\n§r§8Purchase elements", "textures/ui/elemarts/menu_shop", () => shopMenu(player));
  add("§lFusion Altar\n§r§8Fuse elements with Emeralds", "textures/ui/elemarts/menu_fusion", () => fusionMenu(player));
  const ownedIds = Object.keys(data.owned).filter((id) => getElement(id));
  if (ownedIds.length > 1) add("§lSwitch Element\n§r§8Change your active element", el.icon, () => switchMenu(player));
  add("§lGuide\n§r§8How Elemental Arts works", "textures/ui/elemarts/menu_guide", () => guide(player));
  add("§lSettings", "textures/ui/elemarts/menu_settings", () => settingsMenu(player));
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  await actions[res.selection]();
}

// ---------------------------------------------------------------------------
// Arts
// ---------------------------------------------------------------------------

function artStatus(player: Player, ab: AbilityDef, elementId: string): string {
  const cd = remaining(player, ab.id);
  if (cd > 0) return `§7cooling ${(cd / 20).toFixed(1)}s`;
  if (ab.ultimate) {
    const c = getCharge(player, elementId);
    return c >= FULL_CHARGE ? "§e§lREADY" : `§echarge ${Math.floor(c)}%`;
  }
  return "§aready";
}

async function artsMenu(player: Player): Promise<void> {
  const data = getData(player);
  const mod = getElement(data.active);
  if (!mod) return;
  const form = new ActionFormData()
    .title(`${mod.info.color}§l${mod.info.name} Arts`)
    .body("§7Select an art to read about it or cast it from here.\n§8Tip: keeping arts on the hotbar is fastest.");
  const arts = [...mod.abilities].sort((a, b) => a.slot - b.slot);
  for (const ab of arts) {
    form.button(`${ab.ultimate ? "§6★ " : ""}§l${ab.name}§r\n${artStatus(player, ab, mod.info.id)}`, ab.icon);
  }
  form.button("§lBack", "textures/ui/elemarts/menu_guide");
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (res.selection >= arts.length) return mainMenu(player);
  const ab = arts[res.selection];
  const owned = data.owned[mod.info.id];
  const cd = Math.round((ab.baseCooldown * cooldownScaleFor(owned.stage)) / 2) / 10;
  const detail = new MessageFormData()
    .title(`${ab.ultimate ? "§6★ " : ""}§l${ab.name}`)
    .body(
      `§f${ab.summary}\n\n${ab.details.join("\n")}\n\n` +
        `§7Cooldown: §f${ab.ultimate && isCreative(player) ? 10 : cd}s  §7Power: §f${Math.round(powerFor(owned.stage) * 100)}%` +
        (ab.ultimate ? "\n§6Requires a full Ultimate charge (land arts or take hits)." : ""),
    )
    .button1("§l§6Cast now")
    .button2("Back");
  const r = await present(player, detail);
  if (!r || r.canceled) return;
  if (r.selection === 0) {
    tryCast(player, ab.itemId);
    return;
  }
  return artsMenu(player);
}

// ---------------------------------------------------------------------------
// Evolution
// ---------------------------------------------------------------------------

async function evolveMenu(player: Player, id: string): Promise<void> {
  const data = getData(player);
  const mod = getElement(id);
  const owned = data.owned[id];
  if (!mod || !owned) return;
  const el = mod.info;
  const cost = evolveCost(el, owned.stage);
  const lines: string[] = [];
  for (let s = 1; s <= MAX_STAGE; s++) {
    const mark = s < owned.stage ? "§a✔" : s === owned.stage ? "§e►" : "§8•";
    lines.push(`${mark} §fStage ${STAGE_NUMERALS[s - 1]} §7${STAGE_NAMES[s - 1]}§8 — §7${mod.stageNotes[s - 1]}`);
  }
  const form = new MessageFormData()
    .title(`§l§6Evolve ${el.name}`)
    .body(
      `${lines.join("\n")}\n\n§7Each stage: §f+12% damage§7, §f-6% cooldowns§7.\n` +
        (cost === undefined ? "§a" + el.name + " has fully ascended." : `§fNext stage costs §b${cost} Diamonds§f.\n${wallet(player)}`),
    )
    .button1(cost === undefined ? "§8Ascended" : `§l§bEvolve (${cost} Diamonds)`)
    .button2("Back");
  const res = await present(player, form);
  if (!res || res.canceled) return;
  if (res.selection === 0 && cost !== undefined) {
    report(player, evolve(player, id));
    return;
  }
  return mainMenu(player);
}

// ---------------------------------------------------------------------------
// Codex browser (44 elements)
// ---------------------------------------------------------------------------

async function ranksMenu(player: Player): Promise<void> {
  const data = getData(player);
  const form = new ActionFormData()
    .title("§l§6Element Codex")
    .body("§7Forty-four elements across eight ranks. Sealed elements awaken in future updates.");
  for (const r of RANKS) {
    const list = elementsOfRank(r.id);
    const have = list.filter((e) => data.owned[e.id]).length;
    form.button(`${r.color}§l${r.name}§r\n§8${have}/${list.length} owned`, r.icon);
  }
  form.button("§lBack", "textures/ui/elemarts/menu_guide");
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (res.selection >= RANKS.length) return mainMenu(player);
  return rankMenu(player, RANKS[res.selection]);
}

async function rankMenu(player: Player, rank: RankDef): Promise<void> {
  const list = elementsOfRank(rank.id);
  const form = new ActionFormData().title(`${rank.color}§l${rank.name} Elements`).body(`§7${list.length} elements of ${rankLabel(rank)}§7 rank.`);
  for (const el of list) form.button(`${isImplemented(el.id) ? el.color : "§8"}§l${el.name}§r\n${statusOf(player, el)}`, el.icon);
  form.button("§lBack", "textures/ui/elemarts/menu_guide");
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (res.selection >= list.length) return ranksMenu(player);
  return elementDetail(player, list[res.selection], () => rankMenu(player, rank));
}

async function elementDetail(player: Player, el: ElementInfo, back: () => Promise<void>): Promise<void> {
  const mod = getElement(el.id);
  const arts = mod ? "\n\n" + mod.abilities.map((a) => `${a.ultimate ? "§6★ " : "§e• "}${a.name}§7 — ${a.summary}`).join("\n") : "";
  const form = new MessageFormData()
    .title(`${el.color}§l${el.name}`)
    .body(
      `${rankLabel(rankOf(el.rank))} §8· ${statusOf(player, el)}\n§7${el.theme}\n\n${acquireText(el)}` +
        (isImplemented(el.id) ? arts : "\n\n§8This element is sealed. It awakens in a future update."),
    )
    .button1("Back")
    .button2("Close");
  const res = await present(player, form);
  if (!res || res.canceled || res.selection !== 0) return;
  return back();
}

// ---------------------------------------------------------------------------
// Purchase / Fusion / Switch
// ---------------------------------------------------------------------------

async function shopMenu(player: Player): Promise<void> {
  const data = getData(player);
  const list = RANKS.flatMap((r) => elementsOfRank(r.id)).filter((e) => e.acquire.kind !== "fusion");
  const form = new ActionFormData().title("§l§bDiamond Exchange").body(`§7Purchase elements directly.\n${wallet(player)}`);
  for (const el of list) {
    const owned = !!data.owned[el.id];
    form.button(
      `${isImplemented(el.id) ? el.color : "§8"}§l${el.name}§r §8${rankOf(el.rank).name}\n` +
        (owned ? "§aOwned" : isImplemented(el.id) ? `§b${purchaseCost(el)} Diamonds` : `§8Sealed · ${purchaseCost(el)} Diamonds`),
      el.icon,
    );
  }
  form.button("§lBack", "textures/ui/elemarts/menu_guide");
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (res.selection >= list.length) return mainMenu(player);
  const el = list[res.selection];
  if (data.owned[el.id] || !isImplemented(el.id)) return elementDetail(player, el, () => shopMenu(player));
  const confirm = new MessageFormData()
    .title(`§l§bBuy ${el.name}`)
    .body(`${el.color}${el.name}§r · ${rankLabel(rankOf(el.rank))}\n§7${el.theme}\n\n§fCost: §b${purchaseCost(el)} Diamonds\n${wallet(player)}`)
    .button1("§l§bPurchase")
    .button2("Back");
  const r = await present(player, confirm);
  if (!r || r.canceled) return;
  if (r.selection === 0) return report(player, purchase(player, el.id));
  return shopMenu(player);
}

async function fusionMenu(player: Player): Promise<void> {
  const data = getData(player);
  const list = RANKS.flatMap((r) => elementsOfRank(r.id)).filter((e) => e.acquire.kind === "fusion");
  const form = new ActionFormData()
    .title("§l§aFusion Altar")
    .body(`§7Combine two elements you wield into a higher-ranked one. You keep both originals.\n${wallet(player)}`);
  for (const el of list) {
    const recipe = el.acquire.kind === "fusion" ? el.acquire.recipe : ["", ""];
    const [a, b] = recipe.map((id) => elementInfo(id));
    const ready = !!(data.owned[recipe[0]] && data.owned[recipe[1]]);
    form.button(
      `${isImplemented(el.id) ? el.color : "§8"}§l${el.name}§r §8${rankOf(el.rank).name}\n` +
        `${ready ? "§a" : "§8"}${a?.name} + ${b?.name} · ${fusionCost(el)} Emeralds`,
      el.icon,
    );
  }
  form.button("§lBack", "textures/ui/elemarts/menu_guide");
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  if (res.selection >= list.length) return mainMenu(player);
  const el = list[res.selection];
  if (data.owned[el.id] || !isImplemented(el.id)) return elementDetail(player, el, () => fusionMenu(player));
  const confirm = new MessageFormData()
    .title(`§l§aFuse ${el.name}`)
    .body(`${acquireText(el)}\n${wallet(player)}`)
    .button1("§l§aFuse")
    .button2("Back");
  const r = await present(player, confirm);
  if (!r || r.canceled) return;
  if (r.selection === 0) return report(player, fuse(player, el.id));
  return fusionMenu(player);
}

async function switchMenu(player: Player): Promise<void> {
  const data = getData(player);
  const ids = Object.keys(data.owned).filter((id) => getElement(id));
  const form = new ActionFormData().title("§lSwitch Element").body("§7Your arts on the hotbar change to the chosen element.");
  for (const id of ids) {
    const el = elementInfo(id)!;
    form.button(`${el.color}§l${el.name}§r\n§8Stage ${STAGE_NUMERALS[data.owned[id].stage - 1]}${data.active === id ? " · active" : ""}`, el.icon);
  }
  const res = await present(player, form);
  if (!res || res.canceled || res.selection === undefined) return;
  const id = ids[res.selection];
  data.active = id;
  touch(player, true);
  giveArts(player);
  player.sendMessage(`§aActive element: ${elementInfo(id)?.name}.`);
}

// ---------------------------------------------------------------------------
// Guide / Settings
// ---------------------------------------------------------------------------

async function guide(player: Player): Promise<void> {
  const form = new ActionFormData()
    .title("§l§6Elemental Arts Guide")
    .body(
      "§6Casting\n" +
        "§fYour element's §efour arts and one ultimate§f sit on your hotbar. Select one and §euse§f it: " +
        "tap/hold on touch screens, right-click on PC, left trigger on controller. Arts cannot be dropped and stay with you on death.\n\n" +
        "§6Cooldowns\n§fA radial sweep on each hotbar icon and the bar above the hotbar show when arts are ready " +
        "(§a1§f = ready, §82 §73.5s§f = cooling).\n\n" +
        "§6Ultimate\n§fLanding arts, taking hits and simply attuning over time fill the §6★ charge§f. " +
        "At 100% the ultimate can be unleashed. Creative mode keeps it charged.\n\n" +
        "§6Progression\n§f• One starter element is free.\n• §bDiamonds§f purchase elements and evolve them (Stages I-V: more damage, shorter cooldowns, new tricks).\n" +
        "• §aEmeralds§f fuse two owned elements into a higher rank.\n• 44 elements across Common, Uncommon, Rare, Super, Epic, Ultra, Legendary and Mystic ranks.\n\n" +
        "§6Earth tips\n§f• Recast §eLithic Armor§f while it is up to detonate it.\n• §eEarthen Grasp§f locks onto the creature you look at (aim assist included).\n" +
        "• §eTectonic Rupture§f spires briefly wall enemies off.\n\n" +
        "§bWater tips\n§f• §bWater Jet§f follows your aim while it flows; sweep it across groups.\n" +
        "• §bFlow Step§f can be used again within 1.5s to chain a second dash.\n" +
        "• §bAqua Prison§f needs a creature in your sights (aim assist included).\n" +
        "• Every Water art puts out fires.\n\n" +
        "§7Own more than one element? Use §fSwitch Element§7 in the Codex.\n" +
        "§7Lost your Codex? Craft one (Book + Cobblestone) or type §f/elemarts:codex§7.",
    )
    .button("§lBack", "textures/ui/elemarts/menu_guide");
  const res = await present(player, form);
  if (res && !res.canceled) return mainMenu(player);
}

async function settingsMenu(player: Player): Promise<void> {
  const data = getData(player);
  const form = new ModalFormData()
    .title("§lSettings")
    .toggle("Cooldown bar above the hotbar", { defaultValue: data.settings.hud })
    .toggle("Camera shake on heavy impacts", { defaultValue: data.settings.shake })
    .toggle("Cinematic titles and screen flashes", { defaultValue: data.settings.cinematic })
    .toggle("§cReset all my Elemental Arts progress", { defaultValue: false })
    .submitButton("Save");
  const res = await present(player, form);
  if (!res || res.canceled || !res.formValues) return;
  const v = res.formValues;
  data.settings.hud = v[0] === true;
  data.settings.shake = v[1] === true;
  data.settings.cinematic = v[2] === true;
  touch(player, true);
  if (v[3] === true) {
    const confirm = new MessageFormData()
      .title("§l§cReset progress?")
      .body("§fThis removes every element, evolution stage and ultimate charge you own. Diamonds and Emeralds spent are not refunded.")
      .button1("§l§cReset")
      .button2("Cancel");
    const r = await present(player, confirm);
    if (r && !r.canceled && r.selection === 0) report(player, resetProgress(player));
    return;
  }
  player.sendMessage("§aSettings saved.");
}
