import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Vector3 } from "three";
import { CombatSystem } from "../src/combat/CombatSystem.ts";
import { ProjectileSystem } from "../src/combat/ProjectileSystem.ts";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { CombatEffects } from "../src/effects/CombatEffects.ts";
import { EnemySystem } from "../src/enemies/EnemySystem.ts";
import { createEnemyRegistry } from "../src/enemies/index.ts";
import { WANDERER, WandererModel } from "../src/enemies/species/wanderer.ts";
import type { EnemySpecies } from "../src/enemies/types.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";
import { createPlantRegistry } from "../src/plants/index.ts";
import { type PlacedPlant, PlantSystem } from "../src/plants/PlantSystem.ts";
import { SEED_BLASTER, SeedBlasterModel } from "../src/plants/species/seedBlaster.ts";
import type { PlantSpecies } from "../src/plants/types.ts";

/**
 * The Phase 8 rules with stand-in models (the real characters have their own
 * tests): piercing boomerangs, swallowing and digestion, the shy shield and
 * its shockwave, and the one-time leap over a plant.
 */

const SPAWN_X = 11;
const ground = (x: number) => (x > -9 && x < 9 ? 0.62 : 0);
const colX = (col: number) => -8 + col * 2;

const blasterLike = (id: string, combat: PlantSpecies["combat"]): PlantSpecies => ({ ...SEED_BLASTER, id, name: id, createModel: () => new SeedBlasterModel(), combat });
const MAPLE = blasterLike("t-maple", {
  maxHealth: 100,
  front: 0.6,
  attack: { damage: 14, interval: 100, projectileSpeed: 8.5, projectile: "samara", boomerang: { range: 12 } },
});
const PITCHER = blasterLike("t-pitcher", { maxHealth: 180, front: 0.6, devour: { range: 2.4, digest: 6 } });
const MIMOSA = blasterLike("t-mimosa", { maxHealth: 2000, front: 0.6, shield: { duration: 6, recharge: 14, push: 2.4, reach: 2.6, rows: 1, stun: 0.8 } });

class LeaperModel extends WandererModel {
  constructor() {
    super();
    this.vaultTiming = { takeoff: 0.3, air: 0.8, recover: 1.2 };
  }
}
const LEAPER: EnemySpecies = { ...WANDERER, id: "t-leaper", name: "Leaper", speed: 0.6, createModel: () => new LeaperModel(), vault: { clearance: 1.3 }, swallowable: true };
const BIG: EnemySpecies = { ...WANDERER, id: "t-big", name: "Big", swallowable: false };

function arena() {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const layer = new Group();
  const lanes = [0, 1, 2, 3, 4].map((row) => ({ row, z: layout.laneZ(row), entry: new Vector3(12, 0.62, layout.laneZ(row)) }));
  let s = 11;
  const random = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const registry = createPlantRegistry().register(MAPLE).register(PITCHER).register(MIMOSA);
  const plants = new PlantSystem({ layout, grid, registry, layer, events, lanes });
  const enemies = new EnemySystem({ registry: createEnemyRegistry().register(LEAPER).register(BIG), layer, events, lanes, spawnX: SPAWN_X, exitX: -10, groundHeight: ground, random });
  const effects = new CombatEffects();
  let combat: CombatSystem | null = null;
  const projectiles = new ProjectileSystem({
    layer,
    exitX: SPAWN_X + 1.2,
    groundHeight: ground,
    resolveHit: (p, from, to) => combat!.resolveHit(p, from, to),
    onReturn: (p) => combat!.shotReturned(p),
  });
  combat = new CombatSystem({ plants, enemies, projectiles, events, rangeMaxX: SPAWN_X + 0.5, laneZ: (row) => layout.laneZ(row), groundHeight: ground, tileSize: 2, effects });
  let time = 0;
  const log: { t: number; type: string; data: Record<string, unknown> }[] = [];
  for (const type of ["projectile:hit", "projectile:returned", "plant:devoured", "plant:burped", "plant:lunged", "plant:sheltered", "plant:blocked", "enemy:bite", "enemy:vaulted", "enemy:landed", "enemy:pushed", "enemy:died", "plant:died"] as const) {
    events.on(type, (data) => log.push({ t: time, type, data: data as unknown as Record<string, unknown> }));
  }
  const step = (dt: number) => {
    time += dt;
    plants.update(dt, time);
    combat!.update(dt);
    enemies.update(dt, time);
    projectiles.update(dt);
    effects.update(dt);
  };
  const run = (seconds: number, until?: () => boolean, dt = 1 / 60) => {
    const end = time + seconds;
    while (time < end - 1e-9) {
      step(Math.min(dt, end - time));
      if (until?.()) break;
    }
    return time;
  };
  const plant = (species: string, row: number, col: number) => {
    const result = plants.plant(species, { row, col }, { animate: false });
    assert.ok(result.ok, `planted ${species}`);
    return result.plant;
  };
  const zombie = (species: string, row: number, x: number) => {
    const enemy = enemies.spawn(species, row)!;
    enemy.x = x;
    enemy.model.settle();
    return enemy;
  };
  const events_ = (type: string) => log.filter((l) => l.type === type);
  return { plants, enemies, combat, projectiles, events, run, plant, zombie, log: events_, get time() { return time; } };
}

test("a boomerang samara pierces every zombie in its lane on the way out, and again on the way back", () => {
  const a = arena();
  a.plant("t-maple", 2, 1);
  const zs = [3, 4.5, 6].map((x) => a.zombie("wanderer", 2, x));
  const other = a.zombie("wanderer", 3, 3.5);
  a.run(6, () => a.log("projectile:returned").length > 0);
  assert.equal(a.log("projectile:returned").length, 1, "it came home");
  assert.equal(a.log("projectile:returned")[0]!.data.caught, true, "and was caught");
  for (const z of zs) {
    const hits = a.log("projectile:hit").filter((h) => h.data.enemyId === z.id).length;
    assert.equal(hits, 2, `zombie at ${z.id} hit once each way`);
    assert.equal(z.health.current, 200 - 28);
  }
  assert.equal(other.health.current, 200, "only its own lane");
  assert.equal(a.projectiles.projectiles.length, 0);
});

test("a boomerang plant only throws at zombies within its range", () => {
  const a = arena();
  a.plant("t-maple", 2, 0); // x = -8: range reaches x = 4
  const far = a.zombie("wanderer", 2, 9.5);
  far.speed; // walking in slowly
  a.run(1.5);
  assert.equal(a.projectiles.projectiles.length, 0, "out of range: no throw yet");
  far.x = 3.5;
  a.run(1.5);
  assert.ok(a.projectiles.projectiles.length > 0 || a.log("projectile:hit").length > 0, "in range: it throws");
});

test("a pitcher swallows a small zombie whole, digests (defenceless), burps, then swallows the next", () => {
  const a = arena();
  const pitcher = a.plant("t-pitcher", 2, 3);
  const first = a.zombie("wanderer", 2, colX(3) + 4);
  a.run(8, () => a.log("plant:devoured").length > 0);
  assert.equal(a.log("plant:lunged").length, 1);
  assert.equal(a.log("plant:devoured").length, 1, "swallowed");
  assert.equal(a.log("enemy:died").at(-1)!.data.cause, "swallowed");
  assert.equal(a.combat.digesting(pitcher.id), true);
  a.run(0.6);
  assert.equal(a.enemies.get(first.id), null, "pulled in and gone");
  // A second one arrives mid-digestion: the pitcher can't swallow, it gets bitten.
  a.zombie("wanderer", 2, colX(3) + 2.4);
  a.run(3);
  assert.equal(a.log("plant:devoured").length, 1, "no second swallow while digesting");
  assert.ok(a.log("enemy:bite").some((b) => b.data.plantId === pitcher.id), "it can't defend itself");
  a.run(6, () => a.log("plant:burped").length > 0);
  assert.equal(a.log("plant:burped").length, 1, "digestion ends with a burp");
  a.run(4, () => a.log("plant:devoured").length > 1);
  assert.equal(a.log("plant:devoured").length, 2, "ready again: swallows the biter");
  assert.equal(a.combat.stats.swallowed, 2);
});

test("a pitcher can't swallow a big zombie, and lets go if its prey is defeated mid-lunge", () => {
  const a = arena();
  const pitcher = a.plant("t-pitcher", 1, 4);
  a.zombie("t-big", 1, colX(4) + 2.3);
  a.run(3);
  assert.equal(a.log("plant:lunged").length, 0, "too big to swallow");
  assert.ok(a.log("enemy:bite").some((b) => b.data.plantId === pitcher.id));
  const b = arena();
  b.plant("t-pitcher", 1, 4);
  const prey = b.zombie("wanderer", 1, colX(4) + 2.3);
  b.run(1, () => b.log("plant:lunged").length > 0);
  assert.equal(prey.held, true, "seized");
  assert.equal(b.enemies.canBeHit(prey), false, "seeds pass it by while it is held");
  b.enemies.damage(prey.id, 1000);
  b.run(2);
  assert.equal(b.log("plant:devoured").length, 0);
  assert.equal(b.combat.digesting(b.plants.plants[0]!.id), false, "back to waiting after the miss");
});

test("a bitten shy plant folds behind its shield and shoves nearby zombies back, then needs to recover", () => {
  const a = arena();
  const mimosa = a.plant("t-mimosa", 2, 3);
  const biter = a.zombie("wanderer", 2, colX(3) + 2.2);
  const beside = a.zombie("wanderer", 3, colX(3) + 1.5);
  const far = a.zombie("wanderer", 2, colX(3) + 6.5);
  a.run(3, () => a.log("plant:sheltered").length > 0);
  const sheltered = a.log("plant:sheltered");
  assert.equal(sheltered.length, 1, "the first bite makes it fold");
  assert.equal(sheltered[0]!.data.pushed, 2, "the biter and the one beside it in the next row");
  const x0 = biter.x;
  a.run(0.4);
  assert.ok(biter.x > x0 + 2, `shoved back (${x0.toFixed(2)} → ${biter.x.toFixed(2)})`);
  assert.ok(beside.x > colX(3) + 3, "the neighbour row too");
  assert.equal(far.stun, 0, "out of reach: untouched");
  const healthAfterFirst = mimosa.health.current;
  assert.equal(healthAfterFirst, 1980, "the bite that triggered it still landed");
  // While the shield is up, a newcomer's bites bounce off.
  a.zombie("wanderer", 2, colX(3) + 2.1);
  a.run(4);
  assert.ok(a.log("plant:blocked").length > 0, "bites bounce off the shield");
  assert.equal(mimosa.health.current, healthAfterFirst, "no damage through the shield");
  // After the shield, bites hurt again, but it can't fold again until it has recovered.
  a.run(3);
  assert.ok(mimosa.health.current < healthAfterFirst, "the shield is down");
  assert.equal(a.log("plant:sheltered").length, 1, "still recovering");
  assert.equal(a.combat.shieldReady(mimosa.id), false);
  a.run(10, () => a.log("plant:sheltered").length >= 2);
  assert.ok(a.log("plant:sheltered").length >= 2, "recovered: folds up again");
  const second = a.log("plant:sheltered")[1]!.t - sheltered[0]!.t;
  assert.ok(second >= 14 - 1e-6, `not before the recharge (${second.toFixed(2)}s)`);
});

test("a leaper jumps the first plant in its way (once), lands behind it, and is hit in mid-air", () => {
  const a = arena();
  const jumped = a.plant("seed-blaster", 2, 6);
  const next = a.plant("seed-blaster", 2, 2);
  a.plant("seed-blaster", 2, 0);
  const leaper = a.zombie("t-leaper", 2, colX(6) + 3);
  a.run(8, () => a.log("enemy:vaulted").length > 0);
  assert.equal(a.log("enemy:vaulted").length, 1);
  assert.equal(a.log("enemy:vaulted")[0]!.data.over, "seed-blaster");
  const before = leaper.health.current;
  let airborneHits = 0;
  a.run(3, () => {
    if (leaper.leap && a.log("projectile:hit").some((h) => h.data.enemyId === leaper.id)) airborneHits = 1;
    return !leaper.leap;
  });
  assert.equal(a.log("enemy:landed").length, 1);
  assert.ok(Math.abs(leaper.x - (colX(6) - 1.3)) < 0.05, `lands past the plant (${leaper.x.toFixed(2)})`);
  assert.ok(airborneHits > 0 && leaper.health.current < before, "vulnerable throughout the leap");
  assert.equal(jumped.health.current, 100, "the jumped plant was never bitten");
  // Then it walks on like any zombie and eats the next plant: no second leap.
  a.run(20, () => a.log("enemy:bite").some((b) => b.data.plantId === next.id) || leaper.health.dead);
  assert.equal(a.log("enemy:vaulted").length, 1, "only ever one leap");
  assert.ok(a.combat.stats.vaults === 1);
});

test("a leaper with a plant right behind the one it jumps lands on the border between them", () => {
  const a = arena();
  a.plant("seed-blaster", 1, 6);
  a.plant("seed-blaster", 1, 5);
  const leaper = a.zombie("t-leaper", 1, colX(6) + 3);
  a.run(10, () => a.log("enemy:landed").length > 0);
  assert.ok(Math.abs(leaper.x - (colX(6) - 1)) < 0.05, `lands between the plants (${leaper.x.toFixed(2)})`);
  a.run(3);
  assert.ok(a.log("enemy:bite").length > 0, "and eats the second plant");
});

test("a shockwave can't shove a zombie in mid-leap, and a pitcher swallows a leaper on the ground", () => {
  const a = arena();
  a.plant("t-pitcher", 3, 2);
  const leaper = a.zombie("t-leaper", 3, colX(2) + 3);
  a.run(5, () => a.log("plant:devoured").length > 0);
  assert.equal(a.log("plant:devoured").length, 1, "swallowed before it could leap");
  assert.equal(a.log("enemy:vaulted").length, 0);
  assert.equal(a.enemies.get(leaper.id)?.gulp != null || a.enemies.get(leaper.id) === null, true);
  const b = arena();
  b.plant("seed-blaster", 2, 6);
  const l2 = b.zombie("t-leaper", 2, colX(6) + 3);
  b.run(8, () => !!l2.leap && l2.leap.time > 0.4);
  assert.equal(b.enemies.knockback(l2.id, 2, 1), false, "no shove mid-leap");
});
