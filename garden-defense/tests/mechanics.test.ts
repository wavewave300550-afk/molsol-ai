import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Vector3 } from "three";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { EnemyRegistry } from "../src/enemies/EnemyRegistry.ts";
import { WANDERER } from "../src/enemies/species/wanderer.ts";
import type { EnemySpecies } from "../src/enemies/types.ts";
import { createBattlefield } from "../src/game/createBattlefield.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";
import { PlantRegistry } from "../src/plants/PlantRegistry.ts";
import { type PlacedPlant, UPROOT_DURATION } from "../src/plants/PlantSystem.ts";
import { SEED_BLASTER } from "../src/plants/species/seedBlaster.ts";
import type { PlantSpecies } from "../src/plants/types.ts";
import { seeded } from "./support/autoplay.ts";

// Stand-ins built from existing characters, so the rules are tested on their own.
const THORNY: PlantSpecies = {
  ...SEED_BLASTER,
  id: "test-thorny",
  combat: { maxHealth: 560, front: 0.8, reflect: 7 },
};
const BURSTY: PlantSpecies = {
  ...SEED_BLASTER,
  id: "test-bursty",
  combat: { maxHealth: 80, front: 0.6, burst: { damage: 400, fuse: 0.9, trigger: 2.6, radius: 1 } },
};
const STICKY: PlantSpecies = {
  ...SEED_BLASTER,
  id: "test-sticky",
  combat: {
    maxHealth: 100,
    front: 1,
    attack: { damage: 8, interval: 1.7, projectileSpeed: 9, projectile: "dew", slow: { speed: 0.5, biteInterval: 1.6, duration: 4 } },
  },
};
const RAGER: EnemySpecies = {
  ...WANDERER,
  id: "test-rager",
  speedJitter: 0,
  combat: { ...WANDERER.combat, maxHealth: 360 },
  rage: { threshold: 0.5, speed: 2.5, biteInterval: 0.7 },
};
const STEADY: EnemySpecies = { ...WANDERER, id: "test-wanderer", speedJitter: 0 };

/** A battlefield with the stand-ins, stepped by hand. */
function field() {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const lanes = [0, 1, 2, 3, 4].map((row) => ({ row, z: layout.laneZ(row), entry: new Vector3(12, 0.62, layout.laneZ(row)) }));
  const registry = new PlantRegistry().register(SEED_BLASTER).register(THORNY).register(BURSTY).register(STICKY);
  const enemyRegistry = new EnemyRegistry().register(WANDERER).register(RAGER).register(STEADY);
  const f = createBattlefield({
    layout,
    grid,
    registry,
    enemyRegistry,
    lanes,
    events,
    layers: { defenders: new Group(), enemies: new Group(), projectiles: new Group(), effects: new Group() },
    curb: 1.2,
    random: seeded(5),
  });
  // A sandbox: no waves, no sky buds.
  f.reset();
  f.director.halt?.();
  const log: { type: keyof GameEvents; data: Record<string, unknown> }[] = [];
  const watch: (keyof GameEvents)[] = [
    "plant:reflected",
    "plant:ignited",
    "plant:burst",
    "plant:died",
    "plant:uprooted",
    "enemy:slowed",
    "enemy:enraged",
    "enemy:step",
    "enemy:bite",
    "enemy:died",
  ];
  for (const type of watch) events.on(type, (data) => log.push({ type, data: data as unknown as Record<string, unknown> }));
  const step = (seconds: number, dt = 1 / 60, until?: () => boolean) => {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) {
      f.plants.update(dt, 0);
      f.combat.update(dt);
      f.enemies.update(dt, 0);
      f.projectiles.update(dt);
      f.effects.update(dt);
      f.bursts.update(dt);
      f.goo.update(dt);
      if (until?.()) return true;
    }
    return false;
  };
  const plant = (id: string, row: number, col: number) => {
    const r = f.plants.plant(id, { row, col }, { animate: false });
    assert.ok(r.ok, `planted ${id}`);
    return r.plant;
  };
  /** A zombie already out of the ground and walking at `x`. */
  const zombie = (id: string, row: number, x: number) => {
    const e = f.enemies.spawn(id, row)!;
    e.x = x;
    e.model.settle();
    return e;
  };
  const events_ = (type: keyof GameEvents) => log.filter((l) => l.type === type);
  return { f, layout, events, step, plant, zombie, log, events_ };
}

test("thorns prick every biter: each bite costs the zombie the reflect damage", () => {
  const t = field();
  const thorny = t.plant("test-thorny", 2, 3);
  const z = t.zombie("test-wanderer", 2, thorny.tile.center.x + 3);
  t.step(12);
  const bites = t.events_("enemy:bite").length;
  const pricks = t.events_("plant:reflected");
  assert.ok(bites >= 8, `it ate for a while (${bites} bites)`);
  assert.equal(pricks.length, bites, "every bite is pricked");
  assert.equal(z.health.current, 200 - 7 * bites, "the thorns did all the damage");
  assert.equal(t.f.combat.stats.reflected, 7 * bites);
  assert.equal(thorny.health.current, 560 - 20 * bites, "the bastion still takes its bites");
  assert.equal(pricks[0]!.data.enemySpeciesId, "test-wanderer");
});

test("a lone zombie gnawing a Thorn Bastion is worn down by the spines", () => {
  const t = field();
  const thorny = t.plant("test-thorny", 2, 3);
  const z = t.zombie("test-wanderer", 2, thorny.tile.center.x + 2.2);
  t.step(40, 1 / 60, () => z.health.dead || thorny.health.dead);
  // 560 health against 20-point bites is 28 bites, and 28 pricks of 7 leave a Wanderer hanging on.
  assert.ok(z.health.fraction < 0.05, `nearly finished (${z.health.current})`);
});

test("a burst plant waits until it has grown, lights its fuse when a zombie comes close, then clears the 3x3 tiles", () => {
  const t = field();
  const bursty = t.f.plants.plant("test-bursty", { row: 2, col: 4 }, { animate: true });
  assert.ok(bursty.ok);
  const px = bursty.plant.tile.center.x;
  const near = t.zombie("test-wanderer", 2, px + 2.4);
  const beside = t.zombie("test-wanderer", 1, px + 2.6);
  const behind = t.zombie("test-wanderer", 3, px - 1.6);
  const farInRow = t.zombie("test-wanderer", 2, px + 6.5);
  const otherRow = t.zombie("test-wanderer", 4, px + 0.5);
  // Still sprouting: nothing happens.
  t.step(0.3);
  assert.equal(t.events_("plant:ignited").length, 0, "not while it is still growing");
  t.step(3, 1 / 60, () => t.events_("plant:ignited").length > 0);
  const lit = t.events_("plant:ignited");
  assert.equal(lit.length, 1);
  assert.ok(bursty.plant.model.igniting);
  // Bites on a lit plant don't matter.
  const before = bursty.plant.health.current;
  t.step(0.85);
  assert.equal(bursty.plant.health.current, before);
  t.step(0.2);
  const burst = t.events_("plant:burst");
  assert.equal(burst.length, 1, "it went off once");
  for (const z of [near, beside, behind]) assert.ok(z.health.dead, `zombie in row ${z.row} at ${(z.x - px).toFixed(1)} caught`);
  assert.ok(!farInRow.health.dead, "out of reach along the row");
  assert.ok(!otherRow.health.dead, "two rows away is out of reach");
  assert.equal(burst[0]!.data.hits, 3);
  assert.equal(burst[0]!.data.defeated, 3);
  assert.ok(!t.f.plants.isAlive(bursty.plant), "used up");
  assert.equal(t.events_("plant:died").length, 0, "spending itself is not losing a plant");
  assert.equal(t.f.combat.stats.plantsLost, 0);
  t.step(1.2);
  assert.equal(t.f.plants.at({ row: 2, col: 4 }), null, "its tile frees up after the burst");
  assert.ok(t.f.bursts.busy, "petals are still fluttering down");
});

test("a burst plant ignores zombies further away and goes off for one walking past beside it", () => {
  const t = field();
  const b = t.plant("test-bursty", 2, 3);
  const px = b.tile.center.x;
  t.zombie("test-wanderer", 2, px + 4);
  t.step(0.1);
  assert.equal(t.events_("plant:ignited").length, 0);
  t.zombie("test-wanderer", 3, px + 0.8);
  t.step(0.1);
  assert.equal(t.events_("plant:ignited").length, 1, "a zombie right beside it in the next row");
});

test("sticky shots slow walking and biting, never stack, and wear off", () => {
  const t = field();
  const shooter = t.plant("test-sticky", 2, 0);
  const z = t.zombie("test-wanderer", 2, 8);
  const free = t.zombie("test-wanderer", 4, 8);
  t.step(6, 1 / 60, () => !!z.slow);
  assert.ok(z.slow, "hit and slowed");
  assert.equal(z.model.tempo, 1 / 1.6, "bites slow down too");
  assert.ok(z.model.sticky > 0.9, "the goo shows");
  // Over the next stretch it keeps being hit, but the slow never deepens and never builds up time.
  let maxLeft = 0;
  let minSpeed = 1;
  const x0 = z.x;
  const f0 = free.x;
  t.step(6, 1 / 60, () => {
    maxLeft = Math.max(maxLeft, z.slow?.left ?? 0);
    minSpeed = Math.min(minSpeed, z.slow?.speed ?? 1);
    return false;
  });
  assert.ok(maxLeft <= 4 + 1e-9, `time only tops up (${maxLeft})`);
  assert.equal(minSpeed, 0.5, "never slower than the effect");
  const slowed = t.events_("enemy:slowed").filter((e) => e.data.id === z.id);
  assert.ok(slowed.length >= 3, "hit again and again");
  assert.equal(slowed.filter((e) => e.data.fresh).length, 1, "it only newly slowed once");
  const ratio = (x0 - z.x) / (f0 - free.x);
  assert.ok(ratio > 0.45 && ratio < 0.56, `walks at half speed (${ratio.toFixed(2)})`);
  // Take the shooter away: once the last glob in flight has landed, the goo dries off after its duration.
  t.f.plants.uproot(shooter.tile);
  t.step(4, 1 / 60, () => t.f.projectiles.projectiles.length === 0);
  t.step(4.3);
  assert.equal(z.slow, null, "worn off");
  assert.equal(z.model.tempo, 1);
  assert.equal(z.model.sticky, 0);
});

test("a sticky zombie bites more slowly", () => {
  const count = (slowed: boolean) => {
    const t = field();
    // Something tough to chew on (its spines won't finish the zombie in time).
    const food = t.plant("test-thorny", 2, 3);
    const z = t.zombie("test-wanderer", 2, food.tile.center.x + 2.3);
    t.step(2);
    const start = t.events_("enemy:bite").length;
    // Keep it gooey throughout without stacking anything.
    for (let i = 0; i < 6; i++) {
      if (slowed) t.f.enemies.applySlow(z.id, { speed: 0.5, biteInterval: 1.6, duration: 4 });
      t.step(1);
    }
    return t.events_("enemy:bite").length - start;
  };
  const normal = count(false);
  const sticky = count(true);
  assert.ok(normal >= 5, `${normal} bites normally`);
  assert.ok(sticky < normal * 0.75, `${sticky} sticky bites vs ${normal}`);
});

test("rage: at half health the zombie throws a tantrum, then walks 2.5x faster and bites sooner for good", () => {
  const t = field();
  const z = t.zombie("test-rager", 2, 8);
  t.step(1);
  t.f.enemies.damage(z.id, 170);
  assert.equal(t.events_("enemy:enraged").length, 0, "above half: still calm");
  t.f.enemies.damage(z.id, 20);
  const raged = t.events_("enemy:enraged");
  assert.equal(raged.length, 1, "snaps once below half");
  assert.ok(z.model.enraged && z.model.throwingTantrum);
  const tantrum = raged[0]!.data.tantrum as number;
  assert.ok(tantrum > 0.5);
  // The tantrum: it stands its ground (and can still be hurt).
  const xStart = z.x;
  t.step(0.25);
  const xSettled = z.x;
  t.step(tantrum - 0.4);
  assert.ok(Math.abs(z.x - xSettled) < 0.02, `stands still while screaming (${(xSettled - z.x).toFixed(3)})`);
  assert.ok(xStart - xSettled < 0.15, "barely slides as it stops");
  assert.ok(t.f.enemies.damage(z.id, 10).taken === 10, "no invulnerability");
  t.f.enemies.damage(z.id, 10);
  assert.equal(t.events_("enemy:enraged").length, 1, "only ever once");
  // Then it charges.
  t.step(2);
  const x1 = z.x;
  t.step(1);
  const rageSpeed = x1 - z.x;
  assert.ok(Math.abs(rageSpeed / (z.speed * 2.5) - 1) < 0.08, `2.5x speed (${rageSpeed.toFixed(2)} vs ${(z.speed * 2.5).toFixed(2)})`);
  assert.ok(Math.abs(z.model.tempo - 1 / 0.7) < 1e-9, "bites come sooner");
  assert.equal(t.f.enemies.speedScale(z), 2.5);
  t.f.enemies.applySlow(z.id, { speed: 0.5, biteInterval: 1.6, duration: 4 });
  assert.equal(t.f.enemies.speedScale(z), 1.25, "goo still slows a raging zombie");
});

test("an enraged zombie chews through a plant faster", () => {
  const time = (rage: boolean) => {
    const t = field();
    const blaster = t.plant("seed-blaster", 2, 3);
    const z = t.zombie("test-rager", 2, blaster.tile.center.x + 2.9);
    if (rage) {
      t.f.enemies.damage(z.id, 185);
      t.step(2);
    }
    let elapsed = 0;
    t.step(60, 1 / 60, () => {
      elapsed += 1 / 60;
      return blaster.health.dead;
    });
    return elapsed;
  };
  const calm = time(false);
  const angry = time(true);
  assert.ok(!Number.isNaN(calm) && calm < 10, `calm ${calm.toFixed(1)} s`);
  assert.ok(angry < calm * 0.85, `angry ${angry.toFixed(1)} s vs calm ${calm.toFixed(1)} s`);
});

test("the shovel digs a plant up: the tile is free at once and the plant pops out and vanishes", () => {
  const t = field();
  const p = t.plant("seed-blaster", 1, 4);
  const removed: string[] = [];
  t.events.on("plant:uprooted", ({ speciesId }) => removed.push(speciesId));
  const root = p.model.root;
  const parent = root.parent;
  assert.ok(parent);
  assert.equal(t.f.plants.uproot({ row: 1, col: 4 })?.id, p.id);
  assert.deepEqual(removed, ["seed-blaster"]);
  assert.equal(t.f.plants.at({ row: 1, col: 4 }), null, "free straight away");
  assert.equal(t.f.plants.uproot({ row: 1, col: 4 }), null, "nothing left to dig");
  assert.ok(t.f.plants.plant("seed-blaster", { row: 1, col: 4 }, { animate: false }).ok, "replant at once");
  t.step(UPROOT_DURATION * 0.5);
  assert.ok(root.position.y > p.tile.center.y + 0.3, "it hops out of the soil");
  assert.ok(root.parent, "still visible mid-hop");
  t.step(UPROOT_DURATION);
  assert.equal(root.parent, null, "gone");
  assert.equal(t.f.combat.stats.plantsLost, 0, "digging up is not losing");
});

test("a zombie no longer stops for a plant that was dug up", () => {
  const t = field();
  const p = t.plant("seed-blaster", 2, 4);
  const z = t.zombie("test-wanderer", 2, p.tile.center.x + 2.6);
  t.step(3);
  assert.ok(z.eating, "eating it");
  t.f.plants.uproot(p.tile);
  t.step(2);
  assert.ok(!z.eating && z.x < p.tile.center.x + 2.2, "walks on");
});

test("footsteps: walking zombies report footfalls, about two per stride", () => {
  const t = field();
  t.zombie("test-wanderer", 0, 8);
  t.step(4);
  const steps = t.events_("enemy:step").length;
  // 0.5 units/s for 4 s with a 1.15-unit stride: about 3.5 steps.
  assert.ok(steps >= 2 && steps <= 5, `${steps} steps`);
});
