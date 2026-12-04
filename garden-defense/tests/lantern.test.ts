import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, type Mesh, SkinnedMesh } from "three";
import type { BloomBud } from "../src/economy/BloomBuds.ts";
import type { LevelDefinition } from "../src/levels/types.ts";
import { LANTERN_BLOOM, LanternBloomModel } from "../src/plants/species/lanternBloom.ts";
import { createTestGame } from "./support/autoplay.ts";

const visibleStats = (model: LanternBloomModel) => {
  let tris = 0;
  let meshes = 0;
  model.root.traverse((o) => {
    if ((o as Mesh).isMesh && o.visible) {
      meshes++;
      const g = (o as Mesh).geometry;
      const count = g.index ? g.index.count : g.attributes.position!.count;
      tris += Math.min(count, g.drawRange.count) / 3;
    }
  });
  return { tris, meshes };
};

const finite = (model: LanternBloomModel) => {
  let ok = true;
  model.root.traverse((o) => {
    if (![o.position.x, o.position.y, o.position.z, o.scale.x, o.scale.y, o.rotation.x, o.rotation.z].every(Number.isFinite)) ok = false;
  });
  return ok && Number.isFinite(model.glow);
};

test("Lantern Bloom: 50 energy, 7 s card, 100 health, 25 energy every 12 s, and no attack", () => {
  assert.equal(LANTERN_BLOOM.id, "lantern-bloom");
  assert.deepEqual(LANTERN_BLOOM.seed, { cost: 50, cooldown: 7 });
  assert.equal(LANTERN_BLOOM.combat.maxHealth, 100);
  assert.equal(LANTERN_BLOOM.combat.attack, undefined, "it never fights");
  assert.equal(LANTERN_BLOOM.production?.amount, 25);
  assert.equal(LANTERN_BLOOM.production?.interval, 12);
  assert.ok(LANTERN_BLOOM.production!.charge >= 2 && LANTERN_BLOOM.production!.charge < 12, "a visible build-up before each release");
});

test("the model is a detailed, skinned character that fits its tile", () => {
  const model = new LanternBloomModel(0);
  const { tris, meshes } = visibleStats(model);
  console.log(`lantern bloom: ${meshes} meshes, ${Math.round(tris)} triangles`);
  // Three lanterns (the hero and two on side shoots), so richer than a Seed Blaster.
  assert.ok(tris > 8000, "not a primitive placeholder");
  assert.ok(tris < 30000, "light enough to fill the back rows");
  assert.ok(meshes <= 8, "a handful of draw calls per plant");
  const names = new Set<string>();
  model.root.traverse((o) => names.add(o.name));
  for (const part of ["soil", "foliage", "lantern", "eyes", "release-point", "glow"]) assert.ok(names.has(part), `has ${part}`);
  let skinned = false;
  model.root.traverse((o) => (skinned ||= o instanceof SkinnedMesh));
  assert.ok(skinned, "the stem bends");
  model.root.scale.setScalar(LANTERN_BLOOM.fieldScale ?? 1);
  model.root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model.root);
  assert.ok(box.min.y > -0.08, `nothing sinks below the soil (${box.min.y.toFixed(2)})`);
  assert.ok(box.max.y > 1.1 && box.max.y < 2.4, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.3, `footprint ${v.toFixed(2)} stays on its tile`);
  model.dispose();
});

test("planting, glowing, releasing, flinching and dying all animate cleanly", () => {
  const model = new LanternBloomModel(1);
  let t = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      t += 1 / 60;
      model.update(1 / 60, t);
    }
    assert.ok(finite(model), "no NaN transforms");
  };
  model.playPlanting();
  assert.ok(model.isAnimating && !model.ready, "sprouting");
  run(3);
  assert.ok(model.ready, "grown");
  // The lanterns light up as the energy builds...
  run(1);
  const dark = model.glow;
  model.setEnergy(1);
  run(1.5);
  assert.ok(model.glow > dark + 0.3, `glow rises with the charge (${dark.toFixed(2)} → ${model.glow.toFixed(2)})`);
  // ...then let it go: a short wind-up, then the light is released.
  const windUp = model.produce();
  assert.ok(windUp > 0 && windUp < 1, `wind-up ${windUp}`);
  run(2);
  assert.ok(model.glow < 0.6, "dims again after releasing");
  model.hurt();
  assert.ok(model.isAnimating, "flinches when bitten");
  model.setHealth(0.3);
  run(1);
  model.die();
  assert.ok(model.dying);
  model.setEnergy(1);
  assert.ok(model.produce() === 0, "a dying plant makes nothing");
  run(3);
  assert.ok(model.finished, "the death animation ends");
  model.dispose();
});

/** A quiet test garden: no zombies for a long while, no sky buds. */
const QUIET: LevelDefinition = {
  id: "quiet",
  number: 1,
  name: "Quiet",
  tagline: "",
  startingEnergy: 200,
  sky: { interval: 999, firstDelay: 999 },
  prep: 300,
  maxAlive: 5,
  theme: ["#fff", "#000"],
  scene: "morning",
  waves: [{ delay: 0, enemies: [{ species: "wanderer", count: 1 }], spacing: [3, 3], big: true }],
};

test("on the lawn: the first bud comes 12 s after sprouting, then every 12 s, worth 25", () => {
  const g = createTestGame({ levels: [QUIET] });
  g.session.start("quiet");
  const { shop, plants, buds, bank } = g.field;
  const releases: { t: number; bud: BloomBud }[] = [];
  g.events.on("plant:produced", ({ amount, speciesId }) => {
    assert.equal(amount, 25);
    assert.equal(speciesId, "lantern-bloom");
    const newest = buds.buds.filter((b) => b.source === "plant").at(-1)!;
    releases.push({ t: g.field.time, bud: newest });
  });
  assert.ok(shop.buy("lantern-bloom", { row: 2, col: 1 }).ok);
  assert.equal(bank.balance, 150, "costs 50");
  assert.equal(shop.status("lantern-bloom").cooldownLeft, 7);
  assert.notEqual(shop.check("lantern-bloom"), null, "the card is recharging");
  const plant = plants.at({ row: 2, col: 1 })!;
  const model = plant.model as LanternBloomModel;
  let readyAt = -1;
  let glowBefore = 0;
  let glowLate = 0;
  g.step(30, 1 / 60, () => {
    if (readyAt < 0 && model.ready) readyAt = g.field.time;
    const left = g.field.production.timeToRelease(plant)!;
    if (releases.length === 0 && left < 5.5 && left > 5) glowBefore = model.glow;
    if (releases.length === 0 && left < 0.3 && left > 0) glowLate = model.glow;
  });
  assert.ok(readyAt > 0);
  assert.equal(releases.length, 2, `two releases in 30 s (${releases.map((r) => r.t.toFixed(2))})`);
  const first = releases[0]!.t - readyAt;
  assert.ok(first >= 12 && first < 12.7, `first release ${first.toFixed(2)} s after sprouting`);
  assert.ok(Math.abs(releases[1]!.t - releases[0]!.t - 12) < 0.05, "then every 12 s");
  assert.ok(glowLate > glowBefore + 0.3, `the lantern lights up before releasing (${glowBefore.toFixed(2)} → ${glowLate.toFixed(2)})`);
  assert.equal(shop.check("lantern-bloom"), null, "the card is ready again after 7 s");
  // Each bud pops out next to its plant, worth 25.
  for (const { bud } of releases) {
    assert.equal(bud.value, 25);
    assert.ok(Math.abs(bud.rest.x - plant.tile.center.x) < 1.6 && Math.abs(bud.rest.z - plant.tile.center.z) < 1.6, "lands near its plant");
  }
  // The first has faded by now (buds last 12 s); the second is still there to collect.
  assert.ok(!buds.buds.includes(releases[0]!.bud), "uncollected buds fade");
  assert.ok(buds.isCollectable(releases[1]!.bud));
  const before = bank.balance;
  assert.ok(buds.collect(releases[1]!.bud));
  g.step(3); // the flight to the counter
  assert.equal(bank.balance, before + 25);
});

test("production stops while paused and resumes on the same beat", () => {
  const g = createTestGame({ levels: [QUIET] });
  g.session.start("quiet");
  const releases: number[] = [];
  g.events.on("plant:produced", () => releases.push(g.field.time));
  assert.ok(g.field.shop.buy("lantern-bloom", { row: 0, col: 0 }).ok);
  const plant = g.field.plants.at({ row: 0, col: 0 })!;
  g.step(8);
  const left = g.field.production.timeToRelease(plant)!;
  const glow = (plant.model as LanternBloomModel).glow;
  g.session.pause();
  g.step(60);
  assert.equal(releases.length, 0, "nothing released during a long pause");
  assert.equal(g.field.production.timeToRelease(plant), left);
  assert.equal((plant.model as LanternBloomModel).glow, glow, "the glow holds still too");
  g.session.resume();
  g.step(left + 0.4);
  assert.equal(releases.length, 1);
});

test("zombies can eat a Lantern Bloom, and a fallen Lantern makes no more energy", () => {
  const g = createTestGame({ levels: [QUIET] });
  g.session.start("quiet");
  const releases: number[] = [];
  g.events.on("plant:produced", () => releases.push(g.field.time));
  assert.ok(g.field.shop.buy("lantern-bloom", { row: 3, col: 4 }).ok);
  const plant = g.field.plants.at({ row: 3, col: 4 })!;
  assert.ok(g.field.enemies.spawn("wanderer", 3));
  let bitten = 0;
  g.events.on("plant:damaged", ({ speciesId }) => speciesId === "lantern-bloom" && bitten++);
  // It never shoots, so the zombie walks right up to it and eats it.
  for (let t = 0; t < 60 && g.field.plants.isAlive(plant); t += 0.5) g.step(0.5);
  assert.equal(g.field.combat.stats.shots, 0, "no attacks");
  assert.equal(g.field.projectiles.projectiles.length, 0);
  assert.ok(!g.field.plants.isAlive(plant), "eaten");
  assert.ok(bitten >= 3, "takes several bites (100 health)");
  assert.equal(g.field.stats().plantsLost, 1);
  const count = releases.length;
  g.step(30);
  assert.equal(releases.length, count, "no more buds from a fallen Lantern");
  assert.equal(g.field.plants.at({ row: 3, col: 4 }), null, "its tile frees up");
});
