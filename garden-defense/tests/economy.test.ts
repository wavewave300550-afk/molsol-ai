import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, type InstancedMesh, type Mesh, PerspectiveCamera, Ray, Vector3 } from "three";
import { AudioEngine } from "../src/audio/AudioEngine.ts";
import { SFX } from "../src/audio/sfx.ts";
import { ECONOMY_CONFIG } from "../src/config.ts";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { BloomBank } from "../src/economy/BloomBank.ts";
import { type BloomBudOptions, BloomBuds } from "../src/economy/BloomBuds.ts";
import { BUD_HEIGHT } from "../src/economy/budArt.ts";
import { SeedShop } from "../src/economy/SeedShop.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";
import { createPlantRegistry } from "../src/plants/index.ts";
import { PlantPlacement } from "../src/plants/PlantPlacement.ts";
import { type PlacedPlant, PlantSystem } from "../src/plants/PlantSystem.ts";
import { SEED_BLASTER } from "../src/plants/species/seedBlaster.ts";

type Logged = { type: keyof GameEvents; data: Record<string, unknown> };

/** A lawn with a bank, a seed shop and the plant system, but no renderer or DOM. */
function garden(starting: number = ECONOMY_CONFIG.startingEnergy) {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const registry = createPlantRegistry();
  const lanes = [0, 1, 2, 3, 4].map((row) => ({ row, entry: new Vector3(12, 0.62, layout.laneZ(row)) }));
  const plants = new PlantSystem({ layout, grid, registry, layer: new Group(), events, lanes });
  const bank = new BloomBank(events, starting);
  const shop = new SeedShop({ bank, plants, registry, events });
  const log: Logged[] = [];
  const types: (keyof GameEvents)[] = [
    "energy:changed",
    "seed:purchased",
    "seed:refused",
    "seed:ready",
    "plant:placed",
    "plant:rejected",
    "seed:armed",
    "bloom:spawned",
    "bloom:collected",
    "bloom:banked",
    "bloom:expired",
  ];
  for (const type of types) events.on(type, (data) => log.push({ type, data: data as unknown as Record<string, unknown> }));
  const of = (type: keyof GameEvents) => log.filter((e) => e.type === type);
  return { layout, grid, events, registry, plants, bank, shop, log, of };
}

/** Bloom buds over a 9×5 lawn of 2-unit tiles (x −9..9, z −5..5). */
function buds(g: ReturnType<typeof garden>, options: Partial<BloomBudOptions> = {}) {
  let s = 11;
  const random = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const layer = new Group();
  const system = new BloomBuds({
    layer,
    bank: g.bank,
    events: g.events,
    area: { minX: -9, maxX: 9, minZ: -5, maxZ: 5 },
    groundHeight: () => 0.62,
    random,
    ...options,
  });
  const run = (seconds: number, dt = 1 / 60) => {
    let left = seconds;
    while (left > 1e-9) {
      const step = Math.min(dt, left);
      system.update(step);
      left -= step;
    }
  };
  return { system, layer, run };
}

// --- The bank ---------------------------------------------------------------

test("a game starts with 200 Bloom Energy; buds are worth 25, every 7 s, lasting 12 s", () => {
  assert.equal(ECONOMY_CONFIG.startingEnergy, 200);
  assert.equal(ECONOMY_CONFIG.bud.value, 25);
  assert.equal(ECONOMY_CONFIG.bud.interval, 7);
  assert.equal(ECONOMY_CONFIG.bud.lifetime, 12);
  assert.equal(garden().bank.balance, 200);
  assert.deepEqual(SEED_BLASTER.seed, { cost: 100, cooldown: 5 });
});

test("the bank never goes negative and ignores nonsense amounts", () => {
  const { bank, of } = garden(100);
  assert.equal(bank.spend(150), false, "can't overspend");
  assert.equal(bank.balance, 100);
  assert.equal(bank.spend(100), true);
  assert.equal(bank.balance, 0);
  assert.equal(bank.spend(1), false);
  assert.equal(bank.earn(-50), 0);
  assert.equal(bank.earn(Number.NaN), 0);
  assert.equal(bank.earn(Number.POSITIVE_INFINITY), 0);
  assert.equal(bank.spend(-20), true, "a negative price is free, never a refund");
  assert.equal(bank.balance, 0);
  assert.equal(bank.earn(25.9), 25, "whole units only");
  assert.deepEqual(
    of("energy:changed").map((e) => [e.data.balance, e.data.delta, e.data.reason]),
    [
      [0, -100, "purchase"],
      [25, 25, "collect"],
    ],
  );
});

// --- Buying seeds -------------------------------------------------------------

test("buying charges the price only after the plant is in the ground", () => {
  const g = garden();
  let plantedWhenCharged: number | null = null;
  g.events.on("energy:changed", () => {
    plantedWhenCharged = g.plants.plants.length;
  });
  const result = g.shop.buy("seed-blaster", { row: 2, col: 3 });
  assert.ok(result.ok);
  assert.equal(result.cost, 100);
  assert.equal(g.bank.balance, 100);
  assert.equal(plantedWhenCharged, 1, "the plant was already placed when energy left the bank");
  assert.deepEqual(
    g.log.map((e) => e.type),
    ["plant:placed", "energy:changed", "seed:purchased"],
  );
  assert.equal(g.shop.stats.purchases, 1);
});

test("an occupied, off-grid or unplantable tile costs nothing and starts no regrow", () => {
  const { shop, bank, plants, grid, of } = garden(1000);
  plants.plant("seed-blaster", { row: 1, col: 1 }, { animate: false });
  assert.deepEqual(shop.buy("seed-blaster", { row: 1, col: 1 }), { ok: false, reason: "occupied" });
  assert.deepEqual(shop.buy("seed-blaster", { row: 7, col: 1 }), { ok: false, reason: "off-grid" });
  grid.tile({ row: 0, col: 0 }).plantable = false;
  assert.deepEqual(shop.buy("seed-blaster", { row: 0, col: 0 }), { ok: false, reason: "not-plantable" });
  assert.equal(bank.balance, 1000, "nothing deducted");
  assert.equal(shop.status("seed-blaster").cooldownLeft, 0, "the card is still ready");
  assert.equal(of("energy:changed").length, 0);
  assert.equal(of("seed:purchased").length, 0);
  assert.equal(plants.plants.length, 1);
  // And the card still works on a free tile straight away.
  assert.ok(shop.buy("seed-blaster", { row: 1, col: 2 }).ok);
  assert.equal(bank.balance, 900);
});

test("without enough energy nothing is planted and the player is told why", () => {
  const { shop, bank, plants, of } = garden(75);
  const status = shop.status("seed-blaster");
  assert.equal(status.affordable, false);
  assert.equal(status.available, false);
  assert.equal(shop.check("seed-blaster"), "energy");
  assert.deepEqual(shop.buy("seed-blaster", { row: 2, col: 2 }), { ok: false, reason: "energy" });
  assert.equal(plants.plants.length, 0, "no plant without payment");
  assert.equal(bank.balance, 75);
  assert.deepEqual(of("seed:refused")[0]!.data, { speciesId: "seed-blaster", reason: "energy", cost: 100, balance: 75 });
  assert.equal(of("plant:placed").length, 0);
  // Exactly enough is enough.
  bank.earn(25);
  assert.ok(shop.buy("seed-blaster", { row: 2, col: 2 }).ok);
  assert.equal(bank.balance, 0);
});

test("after planting, the card regrows for 5 seconds before it can be used again", () => {
  const { shop, bank, of } = garden(1000);
  assert.ok(shop.buy("seed-blaster", { row: 0, col: 0 }).ok);
  let s = shop.status("seed-blaster");
  assert.equal(s.cooldownLeft, 5);
  assert.equal(s.recharge, 0);
  assert.equal(s.available, false);
  assert.equal(s.affordable, true, "plenty of energy, but regrowing");
  assert.deepEqual(shop.buy("seed-blaster", { row: 0, col: 1 }), { ok: false, reason: "cooldown" });
  assert.equal(bank.balance, 900);
  for (let i = 0; i < 150; i++) shop.update(1 / 60); // 2.5 s
  s = shop.status("seed-blaster");
  assert.ok(Math.abs(s.recharge - 0.5) < 1e-6, `half regrown: ${s.recharge}`);
  for (let i = 0; i < 144; i++) shop.update(1 / 60); // 4.9 s
  assert.equal(shop.check("seed-blaster"), "cooldown");
  assert.equal(of("seed:ready").length, 0);
  for (let i = 0; i < 7; i++) shop.update(1 / 60); // ~5.017 s
  assert.equal(shop.check("seed-blaster"), null);
  assert.equal(shop.status("seed-blaster").recharge, 1);
  assert.equal(of("seed:ready").length, 1, "announced once");
  shop.update(1);
  assert.equal(of("seed:ready").length, 1);
  assert.ok(shop.buy("seed-blaster", { row: 0, col: 1 }).ok);
  assert.equal(bank.balance, 800);
});

test("regrowing takes the same game time at any frame rate", () => {
  for (const fps of [7, 30, 60, 144]) {
    const { shop } = garden(1000);
    shop.buy("seed-blaster", { row: 0, col: 0 });
    let t = 0;
    while (shop.check("seed-blaster") === "cooldown") {
      shop.update(1 / fps);
      t += 1 / fps;
    }
    assert.ok(t >= 5 - 1e-9 && t < 5 + 1 / fps + 1e-9, `${fps} fps: ready after ${t.toFixed(3)} s`);
  }
});

test("200 starting energy buys two Seed Blasters (one regrow apart), and not a third", () => {
  const { shop, bank } = garden();
  assert.ok(shop.buy("seed-blaster", { row: 0, col: 0 }).ok);
  shop.update(5);
  assert.ok(shop.buy("seed-blaster", { row: 1, col: 0 }).ok);
  shop.update(5);
  assert.equal(bank.balance, 0);
  assert.equal(shop.check("seed-blaster"), "energy");
  assert.deepEqual(shop.buy("seed-blaster", { row: 2, col: 0 }), { ok: false, reason: "energy" });
});

test("a card that is both regrowing and unaffordable reports regrowing first", () => {
  const { shop } = garden(100);
  shop.buy("seed-blaster", { row: 0, col: 0 });
  assert.equal(shop.check("seed-blaster"), "cooldown");
  shop.update(6);
  assert.equal(shop.check("seed-blaster"), "energy");
});

// --- The planting flow with a shop ---------------------------------------------

/** The real placement flow with stand-ins for the DOM-bound grid pieces. */
function placementFlow(starting: number) {
  const g = garden(starting);
  const interaction = { tapHandler: null as ((cell: { row: number; col: number } | null, source: "pointer" | "keyboard") => boolean) | null, setObjectPicker() {} };
  let shakes = 0;
  const placement = new PlantPlacement({
    plants: g.plants,
    registry: g.registry,
    interaction: interaction as never,
    view: { shake: () => shakes++ } as never,
    markers: { setHoverTone() {} } as never,
    events: g.events,
    layout: g.layout,
    layer: new Group(),
    shop: g.shop,
    keyboardTarget: new EventTarget() as never,
  });
  const tap = (row: number, col: number) => interaction.tapHandler!({ row, col }, "pointer");
  return { ...g, placement, tap, shakes: () => shakes };
}

test("an unaffordable seed can't be picked up; an affordable one plants and is paid for", () => {
  const f = placementFlow(50);
  f.placement.toggle("seed-blaster");
  assert.equal(f.placement.armed, null, "card refused");
  assert.equal(f.of("seed:refused").length, 1);
  assert.equal(f.of("seed:armed").length, 0);
  f.bank.earn(50);
  f.placement.toggle("seed-blaster");
  assert.equal(f.placement.armed, "seed-blaster");
  f.tap(3, 4);
  assert.equal(f.plants.plants.length, 1);
  assert.equal(f.bank.balance, 0);
  assert.equal(f.placement.armed, null, "the seed is used up");
  // Regrowing: the card can't be picked up either.
  f.bank.earn(500);
  f.placement.toggle("seed-blaster");
  assert.equal(f.placement.armed, null);
  assert.equal((f.of("seed:refused").at(-1)!.data as { reason: string }).reason, "cooldown");
  f.placement.dispose();
});

test("tapping a taken tile with a seed in hand shakes it, charges nothing and keeps the seed", () => {
  const f = placementFlow(300);
  f.plants.plant("seed-blaster", { row: 2, col: 2 }, { animate: false });
  f.placement.toggle("seed-blaster");
  f.tap(2, 2);
  assert.equal(f.shakes(), 1);
  assert.equal(f.bank.balance, 300);
  assert.equal(f.placement.armed, "seed-blaster", "still in hand: try another tile");
  f.tap(2, 3);
  assert.equal(f.bank.balance, 200);
  assert.equal(f.plants.plants.length, 2);
  f.placement.dispose();
});

test("a seed in hand that can no longer be paid for goes back to the tray", () => {
  const f = placementFlow(100);
  f.placement.toggle("seed-blaster");
  assert.equal(f.placement.armed, "seed-blaster");
  f.bank.spend(50, "grant");
  f.placement.update(1 / 60, 0);
  assert.equal(f.placement.armed, null);
  f.tap(1, 1);
  assert.equal(f.plants.plants.length, 0, "no free plant");
  assert.equal(f.bank.balance, 50);
  f.placement.dispose();
});

// --- Bloom buds -------------------------------------------------------------------

test("a bud appears every 7 seconds, the first one 7 seconds in", () => {
  const g = garden();
  const { system, run } = buds(g);
  run(6.95);
  assert.equal(system.stats.spawned, 0);
  run(0.1);
  assert.equal(system.stats.spawned, 1);
  run(6.9);
  assert.equal(system.stats.spawned, 1);
  run(0.1);
  assert.equal(system.stats.spawned, 2);
  const spawned = g.of("bloom:spawned").map((e) => e.data as { x: number; z: number });
  for (const at of spawned) assert.ok(at.x > -9 && at.x < 9 && at.z > -5 && at.z < 5, "over the lawn");
});

test("buds keep the same schedule at any frame rate, even with long frames", () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 12, 0.5, 3]) {
    const { system, run } = buds(garden());
    run(70.001, dt);
    assert.equal(system.stats.spawned, 10, `dt ${dt}`);
  }
});

test("an uncollected bud fades away after 12 seconds and gives nothing", () => {
  const g = garden();
  const { system, run } = buds(g, { interval: 1000 });
  const bud = system.spawn({ x: 0, z: 0 })!;
  run(11.9);
  assert.ok(system.buds.includes(bud));
  assert.ok(system.isCollectable(bud));
  run(0.15);
  assert.ok(!system.buds.includes(bud), "gone");
  assert.equal(system.stats.expired, 1);
  assert.equal(g.of("bloom:expired").length, 1);
  assert.equal(g.bank.balance, 200);
  assert.equal(system.collect(bud), false, "can't be collected once gone");
});

test("collecting a bud flies it to the counter, then banks exactly 25 once", () => {
  const g = garden();
  const { system, run } = buds(g, { interval: 1000 });
  const bud = system.spawn({ x: 2, z: 1 })!;
  run(3);
  assert.equal(system.collect(bud), true);
  assert.equal(system.collect(bud), false, "no double collection");
  assert.equal(bud.state, "flying");
  assert.equal(g.bank.balance, 200, "banked on arrival, not on tap");
  run(0.4);
  assert.equal(g.bank.balance, 200);
  run(0.5);
  assert.equal(g.bank.balance, 225);
  assert.equal(system.buds.length, 0);
  run(5);
  assert.equal(g.bank.balance, 225);
  assert.deepEqual(
    g.log.filter((e) => e.type.startsWith("bloom:") || e.type === "energy:changed").map((e) => e.type),
    ["bloom:spawned", "bloom:collected", "energy:changed", "bloom:banked"],
  );
  assert.deepEqual(system.stats, { spawned: 1, released: 0, collected: 1, banked: 1, expired: 0, overflow: 0 });
});

test("a collected bud is never lost to the clock: it banks even if its 12 seconds run out mid-flight", () => {
  const g = garden();
  const { system, run } = buds(g, { interval: 1000 });
  const bud = system.spawn({ x: 0, z: 0 })!;
  run(11.8);
  assert.ok(system.collect(bud));
  run(1);
  assert.equal(g.bank.balance, 225);
  assert.equal(system.stats.expired, 0);
});

test("buds can be caught while drifting down, and by keyboard over their tile", () => {
  const g = garden();
  const { system, run } = buds(g, { interval: 1000 });
  const a = system.spawn({ x: -4, z: 2 })!;
  run(0.8);
  assert.equal(a.state, "falling");
  assert.ok(system.collect(a));
  const b = system.spawn({ x: 5, z: -3 })!;
  run(3);
  assert.equal(system.collectNear(0, 0, 1.6), false, "nothing near the middle");
  assert.equal(system.collectNear(5.4, -3.2, 1.6), true);
  assert.equal(b.state, "flying");
  run(1);
  assert.equal(g.bank.balance, 250);
});

test("a tap ray picks the bud it passes through (with a forgiving radius) and nothing else", () => {
  const g = garden();
  const { system, run } = buds(g, { interval: 1000 });
  const a = system.spawn({ x: -3, z: 0 })!;
  const b = system.spawn({ x: 3, z: 0 })!;
  run(3);
  const eye = new Vector3(0, 24, 17);
  const toward = (p: Vector3, offset = new Vector3()) => new Ray(eye, p.clone().add(offset).sub(eye).normalize());
  assert.equal(system.pick(toward(a.position)), a);
  assert.equal(system.pick(toward(b.position, new Vector3(0.6, 0, 0))), b, "a near miss still counts");
  assert.equal(system.pick(toward(new Vector3(0, 0.62, 0))), null, "empty lawn");
  assert.equal(system.collectAlong(toward(b.position)), true);
  assert.equal(system.pick(toward(b.position)), null, "a flying bud can't be picked again");
});

test("with a camera, a collected bud ends exactly at the counter, shrunk to the icon's size", () => {
  const g = garden();
  const camera = new PerspectiveCamera(34, 16 / 9, 0.5, 400);
  camera.position.set(0, 26, 19);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const target = { position: new Vector3(-2, 21, 13), size: 0.2 };
  const { system, run } = buds(g, { interval: 1000, camera, counterTarget: () => target });
  const bud = system.spawn({ x: 4, z: 2 })!;
  run(3);
  system.collect(bud);
  const start = bud.position.clone();
  let previous = Infinity;
  let frames = 0;
  while (system.buds.includes(bud) && frames < 120) {
    run(1 / 60);
    frames++;
    assert.ok(Number.isFinite(bud.position.x + bud.position.y + bud.position.z + bud.scale), "finite");
    // It closes in on the counter all the way (after the first pop).
    const d = bud.position.distanceTo(target.position);
    if (frames > 12) assert.ok(d < previous + 1e-6, `keeps closing in (frame ${frames})`);
    previous = d;
  }
  assert.ok(frames > 30 && frames < 50, `about 0.7 s of flight (${frames} frames)`);
  assert.ok(start.distanceTo(target.position) > 5);
  assert.ok(bud.position.distanceTo(target.position) < 1e-3, "lands on the counter");
  assert.ok(Math.abs(bud.scale - target.size / BUD_HEIGHT) < 0.01, `icon-sized on arrival: ${bud.scale}`);
  assert.equal(g.bank.balance, 225);
  run(0.2);
  assert.equal(g.bank.balance, 225);
});

test("clearing the lawn banks energy that is already flying and drops the rest", () => {
  const g = garden();
  const { system, run } = buds(g, { interval: 1000 });
  const a = system.spawn({ x: -3, z: 0 })!;
  system.spawn({ x: 3, z: 0 });
  run(2);
  system.collect(a);
  run(0.1);
  system.clear();
  assert.equal(system.buds.length, 0);
  assert.equal(g.bank.balance, 225);
});

test("bud visuals are a handful of instanced meshes with finite matrices, and no on-screen numbers", () => {
  const g = garden();
  const camera = new PerspectiveCamera(34, 16 / 9, 0.5, 400);
  camera.position.set(0, 26, 19);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const { system, layer, run } = buds(g, { interval: 2, camera, counterTarget: () => ({ position: new Vector3(-6, 20, 12), size: 0.2 }) });
  const meshes: InstancedMesh[] = [];
  layer.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as InstancedMesh);
    assert.ok(!(o as { isSprite?: boolean }).isSprite, "no sprites");
  });
  assert.equal(meshes.length, 6, "bodies, petals, halos, light pools, motes, confetti");
  assert.ok(meshes.every((m) => m.isInstancedMesh));
  for (let i = 0; i < 1000; i++) {
    run(1 / 60);
    // Catch the newest bud every 3 s, so older ones are left to fade away.
    const newest = system.buds.filter((b) => system.isCollectable(b)).at(-1);
    if (i % 180 === 90 && newest) system.collect(newest);
    for (const m of meshes) {
      const a = m.instanceMatrix.array;
      for (let k = 0; k < m.count * 16; k++) assert.ok(Number.isFinite(a[k]), `${m.name} matrix`);
    }
  }
  assert.ok(system.stats.collected >= 4, `collected ${system.stats.collected}`);
  assert.ok(system.stats.expired >= 1, `expired ${system.stats.expired}`);
  assert.ok(g.bank.balance > 200);
  assert.equal(layer.children.length, 6, "nothing leaks into the scene");
  system.dispose();
  assert.equal(layer.children.length, 0);
});

test("the collect, energy, plant and refusal sounds exist and are counted", () => {
  for (const name of ["collect", "energyIn", "budAppear", "denied", "plant"] as const) {
    assert.equal(typeof SFX[name], "function", name);
  }
  const audio = new AudioEngine();
  assert.deepEqual(Object.keys(audio.stats).sort(), Object.keys(SFX).sort());
  assert.equal(audio.play("collect"), false, "silent until the first user gesture");
});
