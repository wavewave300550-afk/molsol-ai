import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, InstancedMesh, Matrix4, type Mesh, type Object3D, Vector3 } from "three";
import type { LevelDefinition } from "../src/levels/types.ts";
import { THORN_BASTION, ThornBastionModel } from "../src/plants/species/thornBastion.ts";
import { createTestGame } from "./support/autoplay.ts";

const _m = new Matrix4();

/** Instances that are actually drawn as something (broken spines and free debris slots are collapsed to nothing). */
const liveInstances = (mesh: InstancedMesh) => {
  let n = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, _m);
    if (Math.abs(_m.determinant()) > 1e-12) n++;
  }
  return n;
};

const meshStats = (model: ThornBastionModel) => {
  let visible = 0;
  let drawn = 0;
  let meshes = 0;
  model.root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !o.visible) return;
    meshes++;
    const g = mesh.geometry;
    const tris = Math.min(g.index ? g.index.count : g.attributes.position!.count, g.drawRange.count) / 3;
    const instanced = o instanceof InstancedMesh;
    visible += tris * (instanced ? liveInstances(o) : 1);
    drawn += tris * (instanced ? o.count : 1);
  });
  return { visible, drawn, meshes };
};

const finite = (model: ThornBastionModel) => {
  let ok = true;
  model.root.updateMatrixWorld(true);
  model.root.traverse((o) => {
    if (!o.matrixWorld.elements.every(Number.isFinite)) ok = false;
    const mesh = o as Mesh;
    if (mesh.morphTargetInfluences && !mesh.morphTargetInfluences.every(Number.isFinite)) ok = false;
    if (o instanceof InstancedMesh && !Array.from(o.instanceMatrix.array as Float32Array).every(Number.isFinite)) ok = false;
  });
  return ok;
};

const find = (model: ThornBastionModel, name: string) => {
  const found = model.root.getObjectByName(name);
  assert.ok(found, `has a part named ${name}`);
  return found;
};

/** Runs a model for `seconds` at 60 fps, checking every frame for broken transforms. */
const runner = (model: ThornBastionModel) => {
  let t = 0;
  return (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      t += 1 / 60;
      model.update(1 / 60, t);
      assert.ok(finite(model), `finite transforms at t=${t.toFixed(2)}`);
      each?.();
    }
  };
};

/** Every transform, morph weight and spine matrix, rounded, as one string. */
const snapshot = (model: ThornBastionModel) => {
  model.root.updateMatrixWorld(true);
  const parts: string[] = [];
  const round = (values: ArrayLike<number>) => Array.from(values, (v) => v.toFixed(5)).join(",");
  model.root.traverse((o: Object3D) => {
    parts.push(`${o.name}:${o.visible}:${round(o.matrixWorld.elements)}`);
    const mesh = o as Mesh;
    if (mesh.morphTargetInfluences) parts.push(round(mesh.morphTargetInfluences));
    if (o instanceof InstancedMesh) parts.push(round(o.instanceMatrix.array));
  });
  return parts.join("\n");
};

test("Thorn Bastion: 75 energy, 20 s card, 560 health, pricks biters for 7, and never attacks", () => {
  assert.equal(THORN_BASTION.id, "thorn-bastion");
  assert.equal(THORN_BASTION.name, "Thorn Bastion");
  assert.ok(THORN_BASTION.blurb.length > 10 && !THORN_BASTION.blurb.includes("\n"), "a one-line blurb");
  assert.deepEqual(THORN_BASTION.seed, { cost: 75, cooldown: 20 });
  assert.equal(THORN_BASTION.combat.maxHealth, 560);
  assert.equal(THORN_BASTION.combat.reflect, 7);
  assert.equal(THORN_BASTION.combat.attack, undefined, "it only defends");
  assert.equal(THORN_BASTION.production, undefined, "it makes no energy");
  assert.ok(THORN_BASTION.hitVolumes.length > 0);
});

test("the model is a detailed, light character that fits its tile", () => {
  const model = new ThornBastionModel();
  const { visible, drawn, meshes } = meshStats(model);
  console.log(`thorn bastion: ${meshes} meshes, ${Math.round(visible)} visible / ${Math.round(drawn)} drawn triangles, ${model.spineCount} spines`);
  assert.ok(visible > 6000, "not a primitive placeholder");
  assert.ok(drawn < 26000, "light enough for phones");
  assert.ok(meshes <= 8, `a handful of draw calls (${meshes})`);
  for (const part of ["soil", "body", "face", "crown", "spines", "eyes", "bite-point"]) find(model, part);
  assert.ok(model.spineCount > 500, "a proper coat of spines");
  assert.equal(model.intactSpines, model.spineCount, "all spines intact at full health");

  model.root.scale.setScalar(THORN_BASTION.fieldScale ?? 1);
  model.root.updateMatrixWorld(true);
  // Precise: the posed vertices (three's quick box adds up every morph target's extents at once).
  const box = new Box3().setFromObject(model.root, true);
  assert.ok(box.min.y > -0.05, `nothing sinks below the soil (${box.min.y.toFixed(3)})`);
  assert.ok(box.max.y > 1.3 && box.max.y < 1.9, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.3, `footprint ${v.toFixed(2)} stays on its tile`);

  // Bites land on the front of the globe: `front` matches the bite marker.
  const muzzle = new Vector3();
  assert.ok(model.getMuzzle(muzzle, new Vector3()));
  assert.ok(Math.abs(muzzle.x - THORN_BASTION.combat.front) < 0.03, `front ${THORN_BASTION.combat.front} vs marker ${muzzle.x.toFixed(3)}`);
  assert.ok(muzzle.y > 0.5 && muzzle.y < 1.2, "at zombie bite height");
  model.dispose();
});

test("planting, idling, alert, flinching and pricking all animate cleanly", () => {
  const model = new ThornBastionModel();
  const run = runner(model);
  model.playPlanting();
  assert.ok(model.isAnimating && !model.ready, "rising out of the soil");
  run(3);
  assert.ok(model.ready, "grown");
  run(8); // idle: breathing, blinks, glances, a proud chin-up

  model.setAlert(new Vector3(3, 0.6, 0.2));
  run(1.5);
  model.setAlert(new Vector3(1.6, 0.6, -0.3));
  run(0.5);

  model.hurt();
  assert.ok(model.isAnimating, "flinches when bitten");
  run(0.6);

  // Every bite: the spines flare and a golden glint flashes, then it settles back.
  const glint = find(model, "glint");
  model.prick();
  let flashed = false;
  run(0.15, () => (flashed ||= glint.visible));
  assert.ok(flashed, "the glint flashes on a prick");
  run(1.5);
  assert.ok(!glint.visible, "the glint fades");
  model.setAlert(null);
  run(2);
  model.dispose();
});

test("spines break off, bites show and it dries out as health drops", () => {
  const model = new ThornBastionModel();
  const run = runner(model);
  const full = model.intactSpines;
  let last = full;
  const counts: number[] = [];
  for (let health = 0.95; health > 0; health -= 0.05) {
    model.setHealth(health);
    model.hurt();
    run(0.5);
    const now = model.intactSpines;
    assert.ok(now <= last, `spines never grow back (${last} → ${now} at ${health.toFixed(2)})`);
    counts.push(now);
    last = now;
  }
  console.log(`thorn bastion spines by health: ${counts.join(" ")}`);
  assert.ok(counts[5]! < full * 0.9, "clearly fewer spines at 70% health");
  assert.ok(counts[10]! < full * 0.65, "far fewer by half health");
  assert.ok(last < full * 0.25, `nearly bald when nearly eaten (${last}/${full})`);
  assert.ok(new Set(counts).size >= 5, "spines go in several stages");
  // Broken pieces fly off and land, then fade.
  model.setHealth(0.6);
  run(0.1);
  run(6);
  assert.equal(model.looseSpines, 0, "debris clears away");
  model.dispose();
});

test("defeat topples it into the soil and the animation ends", () => {
  const model = new ThornBastionModel();
  const run = runner(model);
  model.setHealth(0.2);
  run(0.5);
  model.setHealth(0);
  model.die();
  assert.ok(model.dying);
  for (let t = 0; t < 4 && !model.finished; t += 0.1) run(0.1);
  assert.ok(model.finished, "the death animation ends");
  model.dispose();
});

test("settle() poses the same still frame every time (no random blink or chin-up)", () => {
  const a = new ThornBastionModel();
  const b = new ThornBastionModel();
  // Let one of them live a while: blinks, glances and a proud chin-up start at random moments.
  const runB = runner(b);
  b.playPlanting();
  runB(14);
  for (const model of [a, b]) {
    model.lookAt(new Vector3(1, 0.1, 0.3));
    model.settle();
  }
  assert.equal(snapshot(a), snapshot(b));
  // Damaged plants settle the same way too.
  for (const model of [a, b]) {
    model.setHealth(0.4);
    model.settle();
  }
  assert.equal(a.looseSpines, 0, "no debris mid-air in a still pose");
  assert.equal(snapshot(a), snapshot(b));
  a.dispose();
  b.dispose();
});

test("dispose() removes it from the scene", () => {
  const model = new ThornBastionModel();
  const parent = new ThornBastionModel().root;
  parent.add(model.root);
  model.dispose();
  assert.equal(model.root.parent, null);
  assert.ok(!parent.children.includes(model.root));
});

/** A quiet garden: one Wanderer, no sky buds. */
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

test("on the lawn: every bite pricks the Wanderer back, and the Bastion loses spines as it is eaten", () => {
  const g = createTestGame({ levels: [QUIET] });
  // The lead registers the species in the catalogue; register it here too if it isn't there yet.
  if (!g.plantRegistry.get(THORN_BASTION.id)) g.plantRegistry.register(THORN_BASTION);
  g.session.start("quiet");
  assert.ok(g.field.plants.plant("thorn-bastion", { row: 2, col: 1 }, { animate: false }).ok);
  const plant = g.field.plants.at({ row: 2, col: 1 })!;
  const model = plant.model as ThornBastionModel;
  assert.ok(g.field.enemies.spawn("wanderer", 2));
  const pricks: number[] = [];
  let bites = 0;
  g.events.on("plant:reflected", ({ speciesId, amount }) => speciesId === "thorn-bastion" && pricks.push(amount));
  g.events.on("plant:damaged", ({ speciesId }) => speciesId === "thorn-bastion" && bites++);
  for (let t = 0; t < 120 && bites < 8 && g.field.plants.isAlive(plant); t += 0.5) g.step(0.5);
  assert.ok(bites >= 8, `bitten (${bites})`);
  assert.ok(pricks.length >= bites - 1, `pricks the biter back (${pricks.length} pricks, ${bites} bites)`);
  assert.ok(pricks.every((p) => p > 0 && p <= 7), "7 per prick");
  assert.ok(g.field.plants.isAlive(plant), "560 health takes a long time to eat");
  assert.ok(model.intactSpines < model.spineCount, "bites knock spines off");
});
