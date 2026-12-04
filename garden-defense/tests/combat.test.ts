import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, type Object3D, Vector3 } from "three";
import { Health } from "../src/combat/Health.ts";
import { CombatSystem } from "../src/combat/CombatSystem.ts";
import { ProjectileSystem } from "../src/combat/ProjectileSystem.ts";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { CombatEffects } from "../src/effects/CombatEffects.ts";
import { type ActiveEnemy, EnemySystem } from "../src/enemies/EnemySystem.ts";
import { createEnemyRegistry } from "../src/enemies/index.ts";
import { WANDERER, WandererModel } from "../src/enemies/species/wanderer.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";
import { createPlantRegistry } from "../src/plants/index.ts";
import { type PlacedPlant, PlantSystem } from "../src/plants/PlantSystem.ts";
import { SEED_BLASTER, SeedBlasterModel } from "../src/plants/species/seedBlaster.ts";

const SPAWN_X = 11.2;
const ground = (x: number) => (x > -9 && x < 9 ? 0.62 : 0);
/** Where a Wanderer stands to eat a Seed Blaster, from the plant's tile centre. */
const REACH = SEED_BLASTER.combat.front + WANDERER.combat.reach;

type Logged = { t: number; type: keyof GameEvents; data: Record<string, unknown> };

/** A whole battlefield without a renderer: plants, enemies, seeds and the rules, stepped by hand. */
function arena(seed = 7) {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const layer = new Group();
  const lanes = [0, 1, 2, 3, 4].map((row) => ({ row, z: layout.laneZ(row), entry: new Vector3(12, 0.62, layout.laneZ(row)) }));
  let s = seed;
  const random = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const plants = new PlantSystem({ layout, grid, registry: createPlantRegistry(), layer, events, lanes });
  const enemies = new EnemySystem({
    registry: createEnemyRegistry(),
    layer,
    events,
    lanes,
    spawnX: SPAWN_X,
    exitX: -10,
    groundHeight: ground,
    random,
  });
  const effects = new CombatEffects();
  let combat: CombatSystem | null = null;
  const projectiles = new ProjectileSystem({
    layer,
    exitX: SPAWN_X + 1.2,
    groundHeight: ground,
    resolveHit: (p, from, to) => combat!.resolveHit(p, from, to),
    trail: (at) => effects.trail(at),
  });
  combat = new CombatSystem({
    plants,
    enemies,
    projectiles,
    events,
    rangeMaxX: SPAWN_X + 0.5,
    laneZ: (row) => layout.laneZ(row),
    groundHeight: ground,
    effects,
  });
  let time = 0;
  const log: Logged[] = [];
  const types: (keyof GameEvents)[] = [
    "plant:attack",
    "plant:damaged",
    "plant:died",
    "enemy:bite",
    "projectile:hit",
    "enemy:damaged",
    "enemy:died",
    "enemy:removed",
    "enemy:reachedHouse",
  ];
  for (const type of types) events.on(type, (data) => log.push({ t: time, type, data: data as unknown as Record<string, unknown> }));
  const step = (dt: number) => {
    time += dt;
    plants.update(dt, time);
    combat!.update(dt);
    enemies.update(dt, time);
    projectiles.update(dt);
    effects.update(dt);
  };
  /** Runs for `seconds` (or until `until` is true), returns the time reached. */
  const run = (seconds: number, dt = 1 / 60, until?: () => boolean) => {
    const end = time + seconds;
    while (time < end - 1e-9) {
      step(Math.min(dt, end - time));
      if (until?.()) break;
    }
    return time;
  };
  const plant = (row: number, col: number) => {
    const result = plants.plant("seed-blaster", { row, col }, { animate: false });
    assert.ok(result.ok, "planted");
    return result.plant;
  };
  /** A Wanderer already out of the ground at `x` in a lane. */
  const zombie = (row: number, x?: number) => {
    const enemy = enemies.spawn("wanderer", row)!;
    if (x !== undefined) {
      enemy.x = x;
      enemy.model.settle();
    }
    return enemy;
  };
  const events_ = (type: keyof GameEvents) => log.filter((e) => e.type === type);
  return { layout, grid, bus: events, layer, plants, enemies, projectiles, combat: combat!, effects, run, step, plant, zombie, log, events: events_, now: () => time };
}

test("health only ever goes down, never below zero, and ignores bad input", () => {
  const h = new Health(100);
  assert.equal(h.damage(30), 30);
  assert.equal(h.damage(-5), 0);
  assert.equal(h.damage(Number.NaN), 0);
  assert.equal(h.current, 70);
  assert.equal(h.damage(500), 70, "only what is left can be taken");
  assert.ok(h.dead);
  assert.equal(h.damage(10), 0, "nothing more once defeated");
  assert.throws(() => new Health(0));
});

test("combat numbers match the design", () => {
  assert.equal(SEED_BLASTER.combat.maxHealth, 100);
  assert.equal(SEED_BLASTER.combat.attack?.damage, 20);
  assert.equal(SEED_BLASTER.combat.attack?.interval, 1.5);
  assert.equal(WANDERER.combat.maxHealth, 200);
  assert.equal(WANDERER.combat.bite.damage, 20);
  assert.equal(WANDERER.combat.bite.interval, 1);
});

test("a Seed Blaster shoots a Wanderer down with exactly ten hits, every 1.5 seconds", () => {
  const a = arena();
  const p = a.plant(2, 0);
  const enemy = a.zombie(2);
  a.run(40, 1 / 60, () => a.enemies.enemies.length === 0 && a.projectiles.projectiles.length === 0);
  const damage = a.events("enemy:damaged");
  assert.equal(damage.length, 10, "ten seeds of 20 damage defeat 200 health");
  assert.ok(damage.every((d) => d.data.amount === 20 && d.data.id === enemy.id));
  assert.equal(a.events("enemy:died").length, 1);
  assert.equal(a.events("projectile:hit").length, 10);
  // Shots come on a strict 1.5 s cadence while the target is in range.
  const shots = a.events("plant:attack").filter((e) => e.data.plantId === p.id);
  for (let i = 1; i < shots.length; i++) assert.ok(Math.abs(shots[i]!.t - shots[i - 1]!.t - 1.5) < 0.02, `shot gap ${(shots[i]!.t - shots[i - 1]!.t).toFixed(3)}`);
  // It never reached the plant, the defeated zombie was removed after its animation, and no seed was left behind.
  assert.equal(a.events("enemy:bite").length, 0);
  assert.equal(a.events("enemy:removed").length, 1);
  const died = a.events("enemy:died")[0]!.t;
  const removed = a.events("enemy:removed")[0]!.t;
  assert.ok(removed - died > 2 && removed - died < 2.5, `defeat animation plays out (${(removed - died).toFixed(2)} s)`);
  assert.equal(a.projectiles.projectiles.length, 0);
  assert.equal(p.health.current, 100);
});

test("plants only target their own lane, only ahead of them, and relax when it is clear", () => {
  const a = arena();
  const p = a.plant(1, 4); // x = 0
  a.zombie(2, 6); // next lane
  a.zombie(1, -4); // same lane but behind the plant
  a.run(5);
  assert.equal(a.events("plant:attack").length, 0, "nothing to shoot at");
  assert.equal(a.events("enemy:damaged").length, 0);
  assert.equal((p.model as SeedBlasterModel).winding, false);
});

test("seeds only ever hit enemies in their assigned lane", () => {
  const a = arena();
  const target = a.zombie(1, 6);
  const neighbour = a.zombie(2, 3);
  // A seed flying down lane 1 passes right by the lane-2 zombie.
  a.projectiles.spawn({ row: 1, laneZ: a.layout.laneZ(1), sourceId: 0, position: new Vector3(-8, 1.9, a.layout.laneZ(1)), originX: -8, speed: 11, damage: 20 });
  a.run(2);
  assert.equal(target.health.current, 180);
  assert.equal(neighbour.health.current, 200);
  // A seed in an empty lane flies off the field and is removed.
  a.projectiles.spawn({ row: 4, laneZ: a.layout.laneZ(4), sourceId: 0, position: new Vector3(-8, 1.9, a.layout.laneZ(4)), originX: -8, speed: 11, damage: 20 });
  a.run(3);
  assert.equal(a.projectiles.projectiles.length, 0);
  assert.equal(a.projectiles.stats.exited, 1);
  assert.equal(neighbour.health.current, 200);
});

test("collision is swept: even very slow frames never let a seed tunnel through", () => {
  const a = arena();
  const enemy = a.zombie(3, 2);
  a.projectiles.spawn({ row: 3, laneZ: a.layout.laneZ(3), sourceId: 0, position: new Vector3(-6, 1.9, a.layout.laneZ(3)), originX: -6, speed: 11, damage: 20 });
  // 4 fps: a seed travels 2.75 units per step, far more than the zombie is wide.
  a.run(2, 0.25);
  assert.equal(enemy.health.current, 180);
  assert.equal(a.projectiles.stats.hits, 1);
});

test("a zombie stops at a plant, bites on the 1 s beat with damage on the chomp, and walks on when it falls", () => {
  const a = arena();
  const p = a.plant(2, 4); // x = 0
  const enemy = a.zombie(2, 3.2);
  // Record when each bite starts, to check the damage lands as the jaws close.
  const starts: number[] = [];
  const bite = enemy.model.bite.bind(enemy.model);
  enemy.model.bite = () => {
    starts.push(a.now());
    return bite();
  };
  let closest = Infinity;
  a.run(12, 1 / 60, () => {
    if (!p.health.dead) closest = Math.min(closest, enemy.x);
    return a.grid.isEmpty({ row: 2, col: 4 });
  });
  assert.ok(Math.abs(closest - REACH) < 1e-6, `stops at its eating spot (closest x ${closest.toFixed(4)})`);
  const bites = a.events("enemy:bite");
  assert.equal(bites.length, 5, "five bites of 20 finish a 100-health plant");
  for (let i = 1; i < bites.length; i++) assert.ok(Math.abs(bites[i]!.t - bites[i - 1]!.t - 1) < 0.02, "one bite per second");
  bites.forEach((b, i) => assert.ok(Math.abs(b.t - starts[i]! - 0.32) < 0.02, `damage lands with the chomp (${(b.t - starts[i]!).toFixed(3)} s)`));
  const plantDamage = a.events("plant:damaged");
  assert.equal(plantDamage.length, 5);
  assert.equal(plantDamage.reduce((sum, d) => sum + (d.data.amount as number), 0), 100);
  assert.equal(a.events("plant:died").length, 1);
  // The tile is free again once the defeat animation has played.
  const died = a.events("plant:died")[0]!.t;
  assert.ok(a.now() - died > 1.2, "the defeat animation plays before the tile frees up");
  assert.equal(a.plants.plants.length, 0);
  assert.ok(a.plants.plant("seed-blaster", { row: 2, col: 4 }, { animate: false }).ok, "the tile can be planted again");
  // Meanwhile the zombie has walked on past the spot.
  a.plants.remove({ row: 2, col: 4 });
  const x = enemy.x;
  a.run(2);
  assert.ok(enemy.x < x - 0.5, "walking again");
  assert.equal(enemy.eating, false);
});

test("two zombies eating one plant never deal damage after it has fallen", () => {
  const a = arena();
  const p = a.plant(0, 3); // x = -2
  a.zombie(0, -2 + REACH + 0.01);
  a.zombie(0, -2 + REACH + 0.3);
  a.run(8, 1 / 60, () => p.health.dead);
  a.run(2);
  const total = a.events("plant:damaged").reduce((sum, d) => sum + (d.data.amount as number), 0);
  assert.equal(total, 100, "exactly the plant's health, no overkill counted");
  assert.equal(a.events("plant:died").length, 1);
});

test("no double damage: three plants in a lane finish a zombie with exactly 200 damage", () => {
  const a = arena();
  a.plant(4, 0);
  a.plant(4, 1);
  a.plant(4, 2);
  const enemy = a.zombie(4, 6);
  a.run(20, 1 / 60, () => a.enemies.enemies.length === 0 && a.projectiles.projectiles.length === 0);
  const damage = a.events("enemy:damaged").filter((d) => d.data.id === enemy.id);
  assert.equal(damage.reduce((sum, d) => sum + (d.data.amount as number), 0), 200);
  assert.equal(damage.length, 10);
  assert.equal(a.events("enemy:died").length, 1);
  // Seeds still in the air when it fell flew through the defeated zombie and off the field.
  assert.ok(a.projectiles.stats.fired >= 10);
  assert.equal(a.projectiles.stats.fired, a.projectiles.stats.hits + a.projectiles.stats.exited);
});

test("all five lanes fight at once and stay independent", () => {
  const a = arena();
  const plants = [0, 1, 2, 3, 4].map((row) => a.plant(row, 0));
  const zombies = [0, 1, 2, 3, 4].map((row) => a.zombie(row));
  a.run(45, 1 / 60, () => a.enemies.enemies.length === 0 && a.projectiles.projectiles.length === 0);
  for (const z of zombies) {
    const hits = a.events("enemy:damaged").filter((d) => d.data.id === z.id);
    assert.equal(hits.length, 10, `lane ${z.row}: ten hits`);
    assert.ok(hits.every((h) => h.data.row === z.row));
  }
  for (const p of plants) {
    const shots = a.events("plant:attack").filter((e) => e.data.plantId === p.id);
    assert.ok(shots.every((s) => s.data.row === p.tile.row));
  }
  assert.equal(a.events("enemy:died").length, 5);
  assert.equal(a.enemies.enemies.length, 0);
});

test("the fight plays out the same at 12, 30, 60 and 144 fps", () => {
  const outcome = (fps: number) => {
    const a = arena(3);
    const p = a.plant(2, 3); // x = -2
    // Close enough that the zombie clearly wins the duel (no photo finish to flip).
    const enemy = a.zombie(2, 2.5);
    a.run(30, 1 / fps, () => enemy.health.dead || p.health.dead);
    // Let any seed already in the air land.
    a.run(1, 1 / fps);
    const first = (type: keyof GameEvents) => a.events(type)[0]?.t ?? Infinity;
    return {
      shots: a.events("plant:attack").length,
      bites: a.events("enemy:bite").length,
      firstBite: first("enemy:bite"),
      plantDied: first("plant:died"),
      zombieDied: first("enemy:died"),
      zombieHealth: enemy.health.current,
    };
  };
  const reference = outcome(60);
  for (const fps of [12, 30, 144]) {
    const r = outcome(fps);
    const tolerance = 1.5 / fps + 0.02;
    assert.ok(Math.abs(r.firstBite - reference.firstBite) < tolerance, `${fps} fps first bite ${r.firstBite.toFixed(3)} vs ${reference.firstBite.toFixed(3)}`);
    const end = (o: typeof r) => Math.min(o.plantDied, o.zombieDied);
    assert.ok(Math.abs(end(r) - end(reference)) < tolerance, `${fps} fps fight ends ${end(r).toFixed(3)} vs ${end(reference).toFixed(3)}`);
    assert.equal(r.zombieHealth, reference.zombieHealth, `${fps} fps same damage dealt`);
    assert.ok(Math.abs(r.shots - reference.shots) <= 1, `${fps} fps shots ${r.shots} vs ${reference.shots}`);
  }
});

test("a plant planted right under a zombie is eaten where it stands", () => {
  const a = arena();
  const enemy = a.zombie(1, 1.2);
  const p = a.plant(1, 4); // x = 0, closer than the zombie's reach
  a.run(1);
  assert.ok(enemy.eating);
  assert.ok(Math.abs(enemy.x - 1.2) < 1e-6, "it doesn't jump back or forward");
  a.run(6, 1 / 60, () => p.health.dead);
  assert.ok(p.health.dead);
});

test("plants don't fire while sprouting, and wind up before every seed", () => {
  const a = arena();
  const result = a.plants.plant("seed-blaster", { row: 3, col: 0 });
  assert.ok(result.ok);
  a.zombie(3, 7);
  a.run(1);
  assert.equal(a.events("plant:attack").length, 0, "still growing");
  a.run(1.5);
  assert.ok(a.events("plant:attack").length >= 1, "fires once grown");
});

test("damage shows on the characters, never as numbers or bars", () => {
  const a = arena();
  const p = a.plant(2, 4);
  const enemy = a.zombie(2, 0 + REACH);
  a.run(2.6);
  // Bitten twice: two bite patches are showing.
  const bites = p.model.root.getObjectByName("bites")!;
  assert.ok(bites.visible);
  assert.ok(enemy.eating);
  // A zombie in an empty lane, hit by hand: clothing comes off in stages.
  const other = a.zombie(0, 4);
  const lost = () => [...(other.model as WandererModel).lostClothing].sort();
  for (let i = 0; i < 2; i++) a.enemies.damage(other.id, 20);
  assert.deepEqual(lost(), []);
  a.enemies.damage(other.id, 20);
  assert.deepEqual(lost(), ["tie"]);
  for (let i = 0; i < 2; i++) a.enemies.damage(other.id, 20);
  assert.deepEqual(lost(), ["hair", "sleeveRag", "tie"]);
  for (let i = 0; i < 3; i++) a.enemies.damage(other.id, 20);
  assert.deepEqual(lost(), ["footR", "hair", "sleeveRag", "tie"]);
  // Nothing that could be a health bar, label or number exists in the scene.
  const kinds = new Set<string>();
  a.layer.traverse((o: Object3D) => kinds.add(o.type));
  for (const banned of ["Sprite", "CSS2DObject", "CSS3DObject"]) assert.ok(!kinds.has(banned), `no ${banned}`);
});

test("defeat animations finish and remove the characters, with nothing left behind", () => {
  const a = arena();
  const enemy = a.zombie(0, 4);
  for (let i = 0; i < 10; i++) a.enemies.damage(enemy.id, 20);
  assert.equal(enemy.model.phase, "dying");
  assert.equal(enemy.model.targetable, false);
  assert.equal(a.enemies.damage(enemy.id, 20).taken, 0, "no damage after defeat");
  a.run(1);
  assert.ok(a.layer.children.some((c) => c.name.startsWith("lost-")), "clothing tumbles to the lawn");
  a.run(2);
  assert.equal(a.enemies.enemies.length, 0);
  assert.ok(!a.layer.children.some((c) => c.name.startsWith("lost-") || c === enemy.model.root), "zombie and its clothing are gone");

  const p = a.plant(0, 4);
  a.plants.damage(p.id, 100);
  assert.equal(p.model.dying, true);
  assert.equal(a.plants.damage(p.id, 20), 0, "no damage after defeat");
  assert.equal(a.grid.isEmpty({ row: 0, col: 4 }), false, "the tile is still taken while it wilts away");
  a.run(1.6);
  assert.equal(a.grid.isEmpty({ row: 0, col: 4 }), true);
  assert.ok(!a.layer.children.includes(p.model.root));
});

test("combat poses stay finite through every animation", () => {
  const plant = new SeedBlasterModel(0);
  const zombie = new WandererModel();
  const ok = (root: Object3D) => {
    let good = true;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.matrixWorld.elements.every(Number.isFinite)) good = false;
    });
    return good;
  };
  plant.setAlert(new Vector3(6, 1.5, 0));
  plant.attack();
  zombie.setEating(true);
  zombie.bite();
  let t = 0;
  for (let i = 0; i < 120; i++) {
    t += 1 / 60;
    if (i === 20) plant.hurt();
    if (i === 30) zombie.hit();
    if (i === 40) plant.setHealth(0.3);
    if (i === 50) zombie.setHealth(0.2);
    plant.update(1 / 60, t);
    zombie.update(1 / 60, t, 0);
    assert.ok(ok(plant.root) && ok(zombie.root), `finite at frame ${i}`);
  }
  plant.die();
  zombie.die();
  for (let i = 0; i < 160; i++) {
    t += 1 / 60;
    plant.update(1 / 60, t);
    zombie.update(1 / 60, t, 0);
    assert.ok(ok(plant.root) && ok(zombie.root), `finite while dying at frame ${i}`);
  }
  assert.ok(plant.finished);
  assert.equal(zombie.phase, "gone");
});

test("a zombie defeated mid-bite does no damage with that bite", () => {
  const a = arena();
  const p = a.plant(3, 4);
  const enemy: ActiveEnemy = a.zombie(3, REACH);
  // Wait for the first bite to start, then defeat the zombie before the chomp.
  a.run(2, 1 / 60, () => (enemy.model as unknown as { lastBite: number }).lastBite >= 0.05);
  a.enemies.damage(enemy.id, 200);
  a.run(1);
  assert.equal(p.health.current, 100);
});
