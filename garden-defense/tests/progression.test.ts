import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Vector3 } from "three";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { BloomBank } from "../src/economy/BloomBank.ts";
import { SeedShop } from "../src/economy/SeedShop.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";
import { LEVELS } from "../src/levels/levels.ts";
import { PROGRESS_KEY, ProgressStore } from "../src/levels/ProgressStore.ts";
import type { LevelDefinition } from "../src/levels/types.ts";
import { isPlantUnlocked, STARTER_PLANTS, unlockedPlants } from "../src/levels/unlocks.ts";
import { createPlantRegistry } from "../src/plants/index.ts";
import { PlantPlacement } from "../src/plants/PlantPlacement.ts";
import { type PlacedPlant, PlantSystem } from "../src/plants/PlantSystem.ts";
import { createTestGame, memoryStorage } from "./support/autoplay.ts";

const ids = LEVELS.map((l) => l.id);
const ALL = ["seed-blaster", "lantern-bloom", "thorn-bastion", "burst-balsam", "sticky-dew"].map((id) => ({ id }));

test("the campaign hands out one new plant for each of its first three levels", () => {
  const rewards = LEVELS.map((l) => l.reward ?? null);
  assert.deepEqual(rewards.slice(0, 3), ["thorn-bastion", "burst-balsam", "sticky-dew"]);
  assert.ok(rewards.slice(3).every((r) => r === null), "the last levels are for using them all");
  for (const id of STARTER_PLANTS) assert.ok(!rewards.includes(id), `${id} is a starter, not a reward`);
});

test("plants unlock as their levels are won, and stay unlocked", () => {
  const storage = memoryStorage();
  const progress = new ProgressStore(ids, storage);
  const names = () => unlockedPlants(ALL, LEVELS, progress).map((p) => p.id);
  assert.deepEqual(names(), ["seed-blaster", "lantern-bloom"], "a new garden starts with the two starters");
  progress.recordWin("level-1", 2);
  assert.deepEqual(names(), ["seed-blaster", "lantern-bloom", "thorn-bastion"]);
  progress.recordWin("level-2", 3);
  progress.recordWin("level-3", 1);
  assert.deepEqual(names(), ALL.map((p) => p.id), "all five after level 3");
  // Kept between visits.
  const again = new ProgressStore(ids, storage);
  assert.ok(isPlantUnlocked("sticky-dew", LEVELS, again));
  // A plant no level offers is never locked away; the debug unlock opens everything.
  assert.ok(isPlantUnlocked("mystery-fern", LEVELS, new ProgressStore(ids, memoryStorage())));
  const debug = new ProgressStore(ids, memoryStorage());
  debug.unlockAll();
  assert.equal(unlockedPlants(ALL, LEVELS, debug).length, 5);
});

test("plants the player has met are remembered (for the New! ribbon), and bad save data is ignored", () => {
  const storage = memoryStorage();
  const progress = new ProgressStore(ids, storage);
  assert.equal(progress.hasSeen("thorn-bastion"), false);
  progress.markSeen("thorn-bastion");
  progress.markSeen("thorn-bastion");
  assert.equal(new ProgressStore(ids, storage).hasSeen("thorn-bastion"), true);
  assert.deepEqual(JSON.parse(storage.getItem(PROGRESS_KEY)!).seen, ["thorn-bastion"]);
  // Older saves (no list) and odd ones load cleanly.
  const odd = memoryStorage();
  odd.setItem(PROGRESS_KEY, JSON.stringify({ version: 1, levels: { "level-1": { completed: true, stars: 3 } }, seen: [3, "", "burst-balsam", "burst-balsam", null] }));
  const loaded = new ProgressStore(ids, odd);
  assert.equal(loaded.record("level-1").completed, true);
  assert.equal(loaded.hasSeen("burst-balsam"), true);
  progress.reset();
  assert.equal(progress.hasSeen("thorn-bastion"), false, "a reset forgets them too");
});

test("winning a level for the first time reports the plant it earned (and only the first time)", () => {
  const tiny = (id: string, number: number, reward?: string): LevelDefinition => ({
    id,
    number,
    name: `Test ${number}`,
    tagline: "A test garden.",
    startingEnergy: 300,
    sky: { interval: 4, firstDelay: 1 },
    prep: 1,
    maxAlive: 10,
    theme: ["#ffffff", "#000000"],
    scene: "morning",
    waves: [{ delay: 0, enemies: [{ species: "wanderer", count: 1 }], spacing: [1, 1] }],
    ...(reward ? { reward } : {}),
  });
  const g = createTestGame({ levels: [tiny("t-1", 1, "thorn-bastion"), tiny("t-2", 2)] });
  const plantsWon: (string | null)[] = [];
  g.events.on("level:won", (r) => plantsWon.push(r.plant));
  const winNow = () => {
    g.session.forceWin();
    for (let i = 0; i < 200 && g.session.state === "playing"; i++) g.step(1 / 30, 1 / 30);
  };
  g.session.start("t-1");
  winNow();
  g.session.start("t-1");
  winNow();
  g.session.start("t-2");
  winNow();
  assert.deepEqual(plantsWon, ["thorn-bastion", null, null]);
});

/** The real planting flow with stand-ins for the screen-bound grid pieces, plus a stand-in spade. */
function flow() {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const registry = createPlantRegistry();
  const lanes = [0, 1, 2, 3, 4].map((row) => ({ row, entry: new Vector3(12, 0.62, layout.laneZ(row)) }));
  const plants = new PlantSystem({ layout, grid, registry, layer: new Group(), events, lanes });
  const bank = new BloomBank(events, 1000);
  const shop = new SeedShop({ bank, plants, registry, events });
  const interaction = {
    tapHandler: null as ((cell: { row: number; col: number } | null, source: "pointer" | "keyboard") => boolean) | null,
    setObjectPicker() {},
  };
  let shakes = 0;
  const tones: string[] = [];
  const spade = { armed: false, digs: 0, over: false, setArmed: (a: boolean) => (spade.armed = a), setTarget: (_: unknown, over: boolean) => (spade.over = over), dig: () => spade.digs++ };
  const keys = new EventTarget();
  const placement = new PlantPlacement({
    plants,
    registry,
    interaction: interaction as never,
    view: { shake: () => shakes++ } as never,
    markers: { setHoverTone: (t: string) => tones.push(t) } as never,
    events,
    layout,
    layer: new Group(),
    shop,
    keyboardTarget: keys as never,
    shovel: spade,
  });
  const armed: boolean[] = [];
  events.on("shovel:armed", ({ armed: a }) => armed.push(a));
  const uprooted: string[] = [];
  events.on("plant:uprooted", ({ speciesId }) => uprooted.push(speciesId));
  const tap = (row: number, col: number) => interaction.tapHandler!({ row, col }, "pointer");
  const tapOff = () => interaction.tapHandler!(null, "pointer");
  const key = (code: string) => {
    const e = new Event("keydown", { cancelable: true }) as Event & { code: string };
    Object.assign(e, { code, altKey: false, ctrlKey: false, metaKey: false, repeat: false });
    keys.dispatchEvent(e);
  };
  return { layout, events, plants, bank, placement, spade, tap, tapOff, key, armed, uprooted, tones, hover: (row: number, col: number) => events.emit("tile:hover", { cell: { row, col }, tile: null }), shakes: () => shakes };
}

test("the shovel digs up the plant you tap, with no refund, and goes back in the tray", () => {
  const f = flow();
  assert.ok(f.plants.plant("seed-blaster", { row: 2, col: 3 }, { animate: false }).ok);
  const before = f.bank.balance;
  f.placement.armShovel(true);
  assert.equal(f.placement.shovelArmed, true);
  assert.equal(f.spade.armed, true, "the spade appears");
  // Hovering: gold over a plant, red over bare soil.
  f.hover(2, 3);
  assert.equal(f.tones.at(-1), "dig");
  assert.equal(f.spade.over, true);
  f.hover(1, 1);
  assert.equal(f.tones.at(-1), "invalid");
  // Bare soil: a shake, and the shovel stays in hand.
  f.tap(1, 1);
  assert.equal(f.shakes(), 1);
  assert.equal(f.placement.shovelArmed, true);
  f.tap(2, 3);
  assert.deepEqual(f.uprooted, ["seed-blaster"]);
  assert.equal(f.plants.at({ row: 2, col: 3 }), null, "the tile is free at once");
  assert.equal(f.spade.digs, 1);
  assert.equal(f.placement.shovelArmed, false, "one dig, then it goes back");
  assert.equal(f.bank.balance, before, "digging up is free and refunds nothing");
  assert.deepEqual(f.armed, [true, false]);
  // The freed tile can be planted again straight away.
  assert.ok(f.plants.plant("lantern-bloom", { row: 2, col: 3 }, { animate: false }).ok);
});

test("seed and shovel take turns in the hand; Q, Esc, tapping off the lawn and pausing put the shovel back", () => {
  const f = flow();
  f.placement.armShovel(true);
  f.placement.toggle("seed-blaster");
  assert.equal(f.placement.armed, "seed-blaster");
  assert.equal(f.placement.shovelArmed, false, "picking a seed puts the shovel down");
  f.placement.armShovel(true);
  assert.equal(f.placement.armed, null, "and the other way round");
  f.key("KeyQ");
  assert.equal(f.placement.shovelArmed, false, "Q toggles it");
  f.key("KeyQ");
  assert.equal(f.placement.shovelArmed, true);
  f.key("Escape");
  assert.equal(f.placement.shovelArmed, false);
  f.placement.armShovel(true);
  f.tapOff();
  assert.equal(f.placement.shovelArmed, false);
  f.placement.armShovel(true);
  f.placement.enabled = false;
  assert.equal(f.placement.shovelArmed, false, "pausing drops it");
  f.placement.armShovel(true);
  assert.equal(f.placement.shovelArmed, false, "and it can't be picked up while paused");
});

test("only unlocked plants can be picked up, and number keys follow the tray", () => {
  const f = flow();
  f.placement.setRoster(["lantern-bloom"]);
  f.placement.toggle("seed-blaster");
  assert.equal(f.placement.armed, null, "a locked plant can't be picked");
  f.key("Digit1");
  assert.equal(f.placement.armed, "lantern-bloom", "key 1 is the first card on show");
  f.placement.setRoster(["seed-blaster"]);
  assert.equal(f.placement.armed, null, "a plant leaving the tray is put back");
  f.placement.setRoster(null);
  assert.deepEqual([...f.placement.available], ["seed-blaster", "lantern-bloom", ...f.placement.available.slice(2)]);
});

test("a plant on its way out (or a balsam already gone off) can't be dug up", () => {
  const f = flow();
  assert.ok(f.plants.plant("seed-blaster", { row: 0, col: 0 }, { animate: false }).ok);
  const plant = f.plants.at({ row: 0, col: 0 })!;
  f.plants.damage(plant.id, 10_000);
  assert.equal(f.plants.canUproot({ row: 0, col: 0 }), false);
  f.placement.armShovel(true);
  f.tap(0, 0);
  assert.equal(f.uprooted.length, 0);
  assert.equal(f.shakes(), 1);
});
