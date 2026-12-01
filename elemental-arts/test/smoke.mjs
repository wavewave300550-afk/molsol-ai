// Headless end-to-end smoke test of the compiled behavior-pack scripts.
// Run: npm test   (builds first, then: node --import ./test/register.mjs test/smoke.mjs)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { __overworld as dim, advance, ItemStack, Player, stats, system, world } from "./mocks/server.mjs";
import { ui } from "./mocks/server-ui.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Deterministic randomness so every run exercises the same choreography.
let seed = 1234567;
Math.random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const RP = path.join(ROOT, "packs/resource_packs/elemental_arts_rp");
const warnings = [];
const origWarn = console.warn;
console.warn = (...a) => {
  warnings.push(a.join(" "));
  origWarn(...a);
};

let passed = 0;
async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.log(`  FAIL ${name}\n       ${e.stack ?? e}`);
    process.exitCode = 1;
  }
}

const fx = () => [...dim.entities].filter((e) => e.typeId.startsWith("elemarts:") && e.valid);
const count = (p, id) => p.container.slots.filter((s) => s && s.typeId === id).reduce((n, s) => n + s.amount, 0);
const data = (p) => JSON.parse(p.dyn["elemarts:player_data"] ?? "{}");
const use = (p, typeId) => world.afterEvents.itemUse.__fire({ source: p, itemStack: new ItemStack(typeId) });
const crashes = () => warnings.filter((w) => /crashed|could not/.test(w));

// ---------------------------------------------------------------------------------
await import("../packs/behavior_packs/elemental_arts_bp/scripts/main.js");
const commands = {};
system.beforeEvents.startup.__fire({
  customCommandRegistry: {
    registerCommand: (def, cb) => (commands[def.name] = { def, cb }),
    registerEnum: () => undefined,
  },
});
await advance(1);

const player = new Player("Tester", dim, { x: 0.5, y: 64, z: 0.5 });
dim.entities.add(player);

console.log("Elemental Arts smoke test");

await step("custom commands registered", () => {
  assert.ok(commands["elemarts:codex"] && commands["elemarts:arts"]);
});

await step("first join grants the Elemental Codex", async () => {
  world.afterEvents.playerSpawn.__fire({ player, initialSpawn: true });
  await advance(70);
  assert.equal(count(player, "elemarts:codex"), 1);
  assert.ok(stats.titles.some(([t]) => t.includes("Elemental Arts")));
});

await step("Codex starter menu lists 5 starters, sealed ones refuse", async () => {
  ui.queue.push({ selection: 2 }); // Wind (sealed) -> re-shows starter menu
  ui.queue.push(undefined);
  use(player, "elemarts:codex");
  await advance(5);
  const menu = ui.shown.find((s) => s.title.includes("Awaken"));
  assert.equal(menu.buttons.length, 5);
  assert.ok(stats.messages.some((m) => m.includes("sealed")));
  assert.equal(data(player).starter, undefined);
});

await step("choosing Earth awakens it and gives five locked arts", async () => {
  ui.queue.length = 0;
  ui.queue.push({ selection: 0 }, { selection: 0 });
  await advance(12);
  use(player, "elemarts:codex");
  await advance(5);
  const d = data(player);
  assert.equal(d.starter, "earth");
  assert.equal(d.owned.earth.stage, 1);
  const arts = player.container.slots.filter((s) => s && s.typeId.startsWith("elemarts:earth_"));
  assert.equal(arts.length, 5);
  assert.ok(arts.every((a) => a.lockMode === "inventory" && a.keepOnDeath));
});

await step("every form icon exists in the resource pack", () => {
  for (const s of ui.shown) for (const b of s.buttons) if (b?.icon) assert.ok(fs.existsSync(path.join(RP, b.icon + ".png")), b.icon);
});

const zombie = dim.addMob("minecraft:zombie", { x: 0.5, y: 64, z: 7.5 });
const reset = () => {
  zombie.health = 20;
  zombie.location = { x: 0.5, y: 64, z: 7.5 };
};

async function cast(item, ticks) {
  const before = stats.damage.length;
  use(player, item);
  await advance(ticks);
  return stats.damage.slice(before);
}

await step("Boulder Cannon forms, flies, hits and cleans up", async () => {
  reset();
  const hits = await cast("elemarts:earth_boulder_cannon", 40);
  assert.ok(stats.spawned["elemarts:boulder"] >= 1);
  assert.ok(hits.some((h) => h.target === "minecraft:zombie" && h.amount >= 10), "direct hit");
  assert.equal(fx().length, 0);
  assert.ok(stats.cooldowns.elemarts_earth_1 > 0);
});

await step("cooldown blocks an immediate re-cast", async () => {
  const spawned = stats.spawned["elemarts:boulder"];
  await advance(10);
  use(player, "elemarts:earth_boulder_cannon");
  await advance(2);
  assert.equal(stats.spawned["elemarts:boulder"], spawned);
  assert.ok(String(player.actionbar).includes("Boulder Cannon"));
});

await step("Tectonic Rupture erupts 9 spires + fissure, launches and retracts", async () => {
  reset();
  const hits = await cast("elemarts:earth_tectonic_rupture", 80);
  assert.equal(stats.spawned["elemarts:rupture_spike"], 9);
  assert.equal(stats.spawned["elemarts:fissure"], 1);
  assert.ok(hits.some((h) => h.target === "minecraft:zombie"));
  assert.ok(zombie.knocks.some(([, v]) => v > 0.8), "knock-up");
  assert.equal(fx().length, 0);
});

await step("Lithic Armor follows, loses wards to hits, reflects, detonates on recast", async () => {
  reset();
  zombie.location = { x: 0.5, y: 64, z: 2.5 };
  use(player, "elemarts:earth_lithic_armor");
  await advance(5);
  const armor = fx().find((e) => e.typeId === "elemarts:lithic_armor");
  assert.ok(armor, "armor spawned");
  assert.equal(armor.props["elemarts:integrity"], 2);
  assert.ok(player.effects.resistance);
  player.location = { x: 3.5, y: 64, z: 0.5 };
  await advance(1);
  assert.equal(armor.location.x, 3.5, "follows wearer");
  const dmg = stats.damage.length;
  world.afterEvents.entityHurt.__fire({ hurtEntity: player, damage: 4, damageSource: { cause: "entityAttack", damagingEntity: zombie } });
  assert.equal(armor.props["elemarts:integrity"], 1);
  assert.ok(stats.damage.length > dmg, "reflect damage");
  player.location = { x: 0.5, y: 64, z: 0.5 };
  await advance(8);
  use(player, "elemarts:earth_lithic_armor");
  await advance(2);
  assert.equal(armor.props["elemarts:phase"], 2, "detonating");
  await advance(15);
  assert.equal(fx().length, 0);
  assert.equal(player.effects.resistance, undefined, "early end clears resistance");
});

await step("Earthen Grasp seizes, lifts, crushes and slams the aimed target", async () => {
  reset();
  zombie.location = { x: 0.5, y: 64, z: 9.5 };
  player.rotation = { x: 8, y: 0 };
  const seen = [];
  use(player, "elemarts:earth_earthen_grasp");
  for (let t = 0; t < 95; t++) {
    await advance(1);
    seen.push(zombie.location.y);
  }
  assert.equal(stats.spawned["elemarts:earthen_grasp"], 1);
  assert.ok(Math.max(...seen) > 66.5, "lifted into the fist");
  const total = stats.damage.filter((d) => d.target === "minecraft:zombie").length;
  assert.ok(total >= 5, "clench + crushes + slam");
  assert.ok(zombie.location.y < 65.5, "slammed back to the ground");
  assert.equal(fx().length, 0);
  player.rotation = { x: 0, y: 0 };
});

await step("ultimate is refused without full charge", async () => {
  use(player, "elemarts:earth_continental_collapse");
  await advance(2);
  assert.ok(String(player.actionbar).includes("needs full charge"));
  assert.equal(stats.spawned["elemarts:tectonic_plate"] ?? 0, 0);
});

await step("Continental Collapse plays the full choreography and leaves nothing behind", async () => {
  reset();
  zombie.health = 500; // survive every hit so the whole sequence can be observed
  player.gameMode = "Creative";
  zombie.location = { x: 4.5, y: 64, z: 6.5 };
  const z2 = dim.addMob("minecraft:skeleton", { x: -6.5, y: 64, z: -3.5 });
  const shakes = stats.commands.length;
  use(player, "elemarts:earth_continental_collapse");
  await advance(40);
  assert.equal(stats.spawned["elemarts:fissure"], 1 + 6);
  assert.equal(stats.spawned["elemarts:tectonic_plate"], 12);
  assert.ok(zombie.effects.levitation, "suspended");
  await advance(10);
  assert.equal(stats.spawned["elemarts:meteor"], 5);
  await advance(30);
  assert.equal(zombie.effects.levitation, undefined, "slammed down");
  assert.ok(zombie.knocks.some(([, v]) => v < 0), "downward slam");
  await advance(60);
  assert.ok(stats.spawned["elemarts:rupture_spike"] >= 9 + 9, "aftershock spires");
  assert.equal(fx().length, 0);
  assert.ok(stats.commands.length > shakes, "camera shake");
  assert.ok(stats.titles.some(([t]) => t.includes("CONTINENTAL")));
  z2.remove();
  player.gameMode = "Survival";
});

await step("evolution spends diamonds and raises the stage", async () => {
  player.container.addItem(Object.assign(new ItemStack("minecraft:diamond"), { amount: 5 }));
  ui.queue.push((form) => ({ canceled: false, selection: form.buttons.findIndex((b) => b.text.includes("Evolve")) }));
  ui.queue.push({ selection: 0 });
  use(player, "elemarts:codex");
  await advance(5);
  assert.equal(data(player).owned.earth.stage, 2);
  assert.equal(count(player, "minecraft:diamond"), 2);
  const lore = player.container.slots.find((s) => s?.typeId === "elemarts:earth_boulder_cannon").lore.join(" ");
  assert.ok(lore.includes("Stage II"));
});

await step("Element Codex browses all 44 elements across 8 ranks", async () => {
  ui.queue.length = 0;
  await advance(12);
  const shownBefore = ui.shown.length;
  const totals = [];
  for (let r = 0; r < 8; r++) {
    ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Element Codex")) }));
    ui.queue.push({ selection: r });
    ui.queue.push((f) => {
      totals.push(f.buttons.length - 1);
      return { canceled: true, cancelationReason: "UserClosed" };
    });
    use(player, "elemarts:codex");
    await advance(12);
  }
  console.log("       rank sizes:", totals.join(", "));
  assert.equal(totals.reduce((a, b) => a + b, 0), 44);
  assert.deepEqual(totals, [5, 8, 8, 7, 6, 5, 3, 2]);
  assert.ok(ui.shown.length > shownBefore);
});

await step("shop and fusion refuse sealed elements", async () => {
  ui.queue.length = 0;
  await advance(12);
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Diamond Exchange")) }));
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Lightning")) }));
  let detail = "";
  ui.queue.push((f) => {
    detail = f.body;
    return { canceled: true };
  });
  use(player, "elemarts:codex");
  await advance(12);
  assert.ok(detail.includes("sealed"), "sealed detail shown");
  let recipes = 0;
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Fusion Altar")) }));
  ui.queue.push((f) => {
    recipes = f.buttons.length - 1;
    return { canceled: true };
  });
  use(player, "elemarts:codex");
  await advance(12);
  assert.equal(recipes, 29, "fusion recipes (44 - 5 starters - 10 purchasable)");
  assert.equal(Object.keys(data(player).owned).length, 1);
});

await step("/elemarts:codex replaces a lost Codex", async () => {
  player.container.slots = player.container.slots.map((s) => (s?.typeId === "elemarts:codex" ? undefined : s));
  const res = commands["elemarts:codex"].cb({ sourceEntity: player });
  assert.equal(res.status, "Success");
  await advance(3);
  assert.equal(count(player, "elemarts:codex"), 1);
});

await step("ultimate charge builds from landed arts and persists", async () => {
  reset();
  await advance(400);
  const before = data(player).charge.earth ?? 0;
  await cast("elemarts:earth_boulder_cannon", 40);
  await advance(25);
  assert.ok((data(player).charge.earth ?? 0) > before);
});

await step("HUD shows element, stage and cooldown state while an art is held", async () => {
  player.selectedSlotIndex = player.container.slots.findIndex((s) => s?.typeId === "elemarts:earth_tectonic_rupture");
  await advance(6);
  assert.match(String(player.actionbar), /EARTH.*II.*★/);
});

// ----------------------------------------------------------------------------- Water
const marina = new Player("Marina", dim, { x: 40.5, y: 64, z: 0.5 });
dim.entities.add(marina);
const fx2 = () => [...dim.entities].filter((e) => e.typeId.startsWith("elemarts:") && e.valid);
const shark = dim.addMob("minecraft:drowned", { x: 40.5, y: 64, z: 7.5 });
const resetShark = (z = 7.5) => {
  shark.health = 20;
  shark.knocks = [];
  shark.location = { x: 40.5, y: 64, z };
};
const castW = async (item, ticks) => {
  const before = stats.damage.length;
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack(item) });
  await advance(ticks);
  return stats.damage.slice(before).filter((d) => d.target === "minecraft:drowned");
};

await step("a new player can awaken Water as their starter", async () => {
  ui.queue.length = 0;
  world.afterEvents.playerSpawn.__fire({ player: marina, initialSpawn: true });
  await advance(70);
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Water")) }), { selection: 0 });
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:codex") });
  await advance(5);
  const d = JSON.parse(marina.dyn["elemarts:player_data"]);
  assert.equal(d.starter, "water");
  const arts = marina.container.slots.filter((s) => s && s.typeId.startsWith("elemarts:water_")).map((s) => s.typeId);
  assert.deepEqual(arts, ["elemarts:water_jet", "elemarts:water_tidal_push", "elemarts:water_flow_step", "elemarts:water_aqua_prison",
    "elemarts:water_ocean_dominion"]);
});

await step("Water Jet extends, follows aim, batters and pushes, then releases", async () => {
  resetShark();
  shark.onFire = true;
  const hits = await castW("elemarts:water_jet", 45);
  assert.equal(stats.spawned["elemarts:water_jet"], 1);
  assert.ok(hits.length >= 6, `stream hits: ${hits.length}`);
  assert.ok(shark.knocks.every(([h]) => h.z > 0), "pushed along the stream");
  assert.ok(shark.extinguished > 0, "puts out fire");
  assert.equal(fx2().length, 0);
});

await step("Tidal Push rolls forward, sweeps the target along and crashes", async () => {
  resetShark(5.5);
  const hits = await castW("elemarts:water_tidal_push", 45);
  assert.equal(stats.spawned["elemarts:tidal_wave"], 1);
  assert.ok(hits.some((h) => h.amount >= 6), "wave hit");
  assert.ok(shark.knocks.filter(([h]) => h.z > 0.5).length >= 2, "carried by the wave");
  assert.equal(fx2().length, 0);
});

await step("Flow Step dashes on a current and chains a second dash", async () => {
  marina.knocks = [];
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:water_flow_step") });
  await advance(9);
  assert.ok(marina.knocks.length >= 6, "carried for several ticks");
  assert.ok(marina.knocks[0][0].z > 1, "dash heads where the caster looks");
  assert.ok(marina.effects.slow_falling, "no fall damage");
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:water_flow_step") });
  await advance(40);
  assert.equal(stats.spawned["elemarts:riptide"], 2, "chained dash");
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:water_flow_step") });
  await advance(3);
  assert.equal(stats.spawned["elemarts:riptide"], 2, "no third dash at Stage I; cooldown applies");
  assert.equal(fx2().length, 0);
});

await step("Aqua Prison needs a target, then seals, lifts, drowns and bursts", async () => {
  marina.rotation = { x: 0, y: 180 };
  await advance(10);
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:water_aqua_prison") });
  await advance(3);
  assert.ok(String(marina.actionbar).includes("Aim at a creature"));
  assert.equal(stats.spawned["elemarts:aqua_prison"] ?? 0, 0);
  marina.rotation = { x: 4, y: 0 };
  resetShark(9.5);
  const heights = [];
  const before = stats.damage.length;
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:water_aqua_prison") });
  for (let t = 0; t < 80; t++) {
    await advance(1);
    heights.push(shark.location.y);
  }
  const hits = stats.damage.slice(before).filter((d) => d.target === "minecraft:drowned");
  assert.equal(stats.spawned["elemarts:aqua_prison"], 1);
  assert.ok(Math.max(...heights.slice(5, 50)) > 64.3, "suspended inside the sphere");
  assert.ok(hits.length >= 7, `prison ticks: ${hits.length}`);
  assert.ok(shark.effects.slowness, "slowed");
  assert.equal(fx2().length, 0);
  marina.rotation = { x: 0, y: 0 };
});

await step("Ocean Dominion: maelstrom, four colliding waves, geyser, rain, renewal", async () => {
  resetShark(9.5);
  shark.health = 500;
  const crab = dim.addMob("minecraft:zombie", { x: 46.5, y: 64, z: -4.5 });
  crab.health = 500;
  marina.gameMode = "Creative";
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:water_ocean_dominion") });
  await advance(30);
  assert.equal(stats.spawned["elemarts:maelstrom"], 1);
  assert.ok(shark.knocks.length > 3, "spiralled inward");
  await advance(30);
  assert.equal(stats.spawned["elemarts:great_wave"], 4);
  await advance(20);
  assert.equal(stats.spawned["elemarts:geyser"], 1);
  assert.ok(shark.knocks.some(([, v]) => v >= 1.2) || crab.knocks.some(([, v]) => v >= 1.2), "launched by the geyser");
  await advance(50);
  assert.ok(marina.effects.regeneration, "tidal renewal");
  assert.equal(fx2().length, 0);
  assert.ok(stats.titles.some(([t]) => t.includes("OCEAN DOMINION")));
  crab.remove();
  marina.gameMode = "Survival";
});

await step("a second starter can be bought with diamonds and switched to", async () => {
  ui.queue.length = 0;
  await advance(12);
  marina.container.addItem(Object.assign(new ItemStack("minecraft:diamond"), { amount: 8 }));
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Diamond Exchange")) }));
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Earth")) }));
  ui.queue.push({ selection: 0 });
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:codex") });
  await advance(12);
  let d = JSON.parse(marina.dyn["elemarts:player_data"]);
  assert.ok(d.owned.earth && d.owned.water, "owns both");
  assert.equal(d.active, "earth");
  assert.equal(marina.container.slots.filter((s) => s && s.typeId === "minecraft:diamond").length, 0, "8 diamonds spent");
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Switch Element")) }));
  ui.queue.push((f) => ({ canceled: false, selection: f.buttons.findIndex((b) => b.text.includes("Water")) }));
  world.afterEvents.itemUse.__fire({ source: marina, itemStack: new ItemStack("elemarts:codex") });
  await advance(12);
  d = JSON.parse(marina.dyn["elemarts:player_data"]);
  assert.equal(d.active, "water");
  const arts = marina.container.slots.filter((s) => s && s.typeId.startsWith("elemarts:") && s.typeId !== "elemarts:codex");
  assert.ok(arts.length === 5 && arts.every((a) => a.typeId.startsWith("elemarts:water_")), "hotbar shows only Water arts");
});

await step("jet length and pitch properties stay within their declared ranges", () => {
  const jetProps = stats.errors.filter((e) => e.includes("elemarts:length") || e.includes("elemarts:pitch"));
  assert.deepEqual(jetProps, []);
});

await step("leaving mid-cast cancels routines and removes effect entities", async () => {
  use(player, "elemarts:earth_tectonic_rupture");
  await advance(4);
  assert.ok(fx().length > 0);
  world.afterEvents.playerLeave.__fire({ playerId: player.id });
  await advance(1);
  assert.equal(fx().length, 0);
});

await step("no routine crashed and no unknown id was used", () => {
  assert.deepEqual(crashes(), []);
  assert.deepEqual(stats.errors, []);
});

console.log(`\n${passed} checks passed${process.exitCode ? ", some FAILED" : ""}.`);
console.log("particles used:", Object.keys(stats.particles).length, "| sounds used:", Object.keys(stats.sounds).length);
