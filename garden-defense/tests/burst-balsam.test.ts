import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Group, type Mesh, Vector3 } from "three";
import { BURST_BALSAM, BurstBalsamModel } from "../src/plants/species/burstBalsam.ts";

const visibleStats = (model: BurstBalsamModel) => {
  let tris = 0;
  let meshes = 0;
  model.root.traverseVisible((o) => {
    if ((o as Mesh).isMesh) {
      meshes++;
      const g = (o as Mesh).geometry;
      const count = g.index ? g.index.count : g.attributes.position!.count;
      tris += Math.min(count, g.drawRange.count) / 3;
    }
  });
  return { tris, meshes };
};

const finite = (model: BurstBalsamModel) => {
  let ok = true;
  model.root.traverse((o) => {
    const values = [...o.position.toArray(), ...o.scale.toArray(), o.rotation.x, o.rotation.y, o.rotation.z, ...o.quaternion.toArray()];
    if (!values.every(Number.isFinite)) ok = false;
    const influences = (o as Mesh).morphTargetInfluences;
    if (influences && !influences.every(Number.isFinite)) ok = false;
  });
  return ok && Number.isFinite(model.glow);
};

/** Steps the model at 60 fps, checking every frame stays finite. */
const run = (model: BurstBalsamModel, seconds: number, clock: { t: number }) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    clock.t += 1 / 60;
    model.update(1 / 60, clock.t);
    assert.ok(finite(model), `finite transforms at t=${clock.t.toFixed(2)}`);
  }
};

/** Precise (skinned and morphed) bounds on the lawn, after fieldScale. */
const lawnBounds = (model: BurstBalsamModel) => {
  model.root.scale.setScalar(BURST_BALSAM.fieldScale ?? 1);
  model.root.updateMatrixWorld(true);
  return new Box3().setFromObject(model.root, true);
};

test("Burst Balsam: 125 energy, 30 s card, 80 health, and a 400-damage burst after a 0.9 s fuse", () => {
  assert.equal(BURST_BALSAM.id, "burst-balsam");
  assert.equal(BURST_BALSAM.name, "Burst Balsam");
  assert.ok(BURST_BALSAM.blurb.length > 10);
  assert.deepEqual(BURST_BALSAM.seed, { cost: 125, cooldown: 30 });
  assert.equal(BURST_BALSAM.combat.maxHealth, 80);
  assert.deepEqual(BURST_BALSAM.combat.burst, { damage: 400, fuse: 0.9, trigger: 2.6, radius: 1 });
  assert.equal(BURST_BALSAM.combat.attack, undefined);
  assert.ok(BURST_BALSAM.hitVolumes.length > 0);
  const model = BURST_BALSAM.createModel() as BurstBalsamModel;
  model.settle();
  assert.equal(model.ignite(), BURST_BALSAM.combat.burst!.fuse, "the model's fuse matches the stats");
  model.detonate();
  let burst = 0;
  while (!model.finished && burst < 2) {
    burst += 1 / 60;
    model.update(1 / 60, burst);
  }
  assert.ok(burst >= 0.6 && burst <= 0.8 + 1e-6, `burst lasts ${burst.toFixed(2)} s`);
  model.dispose();
});

test("Burst Balsam: a detailed but phone-friendly model with named parts", () => {
  const model = new BurstBalsamModel(0);
  const { tris, meshes } = visibleStats(model);
  assert.ok(tris >= 6000 && tris <= 24000, `triangles: ${tris}`);
  assert.ok(meshes <= 8, `meshes: ${meshes}`);
  for (const name of ["soil", "foliage", "flowers", "pods", "eyes", "pupils", "lids", "burst-point", "bite-point"]) {
    assert.ok(model.root.getObjectByName(name), `has ${name}`);
  }
  // Geometry is shared between plants.
  const other = new BurstBalsamModel(1);
  const a = model.root.getObjectByName("pods") as Mesh;
  const b = other.root.getObjectByName("pods") as Mesh;
  assert.equal(a.geometry, b.geometry);
  model.dispose();
  other.dispose();
});

test("Burst Balsam: fits its tile and stands about 1.3-1.9 units tall on the lawn", () => {
  const model = new BurstBalsamModel(0);
  model.motion = 0;
  model.settle();
  const box = lawnBounds(model);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.2, `footprint ${v.toFixed(2)}`);
  const height = box.max.y;
  assert.ok(height >= 1.3 && height <= 1.9, `height ${height.toFixed(2)}`);
  // Its declared front matches the model's leafy front.
  assert.ok(Math.abs(BURST_BALSAM.combat.front - box.max.x) < 0.15, `front ${BURST_BALSAM.combat.front} vs ${box.max.x.toFixed(2)}`);
  const bite = new Vector3();
  assert.ok(model.getMuzzle(bite, new Vector3()));
  assert.ok(bite.x > 0.2 && bite.x <= BURST_BALSAM.combat.front + 0.05 && bite.y > 0.2 && bite.y < 1.2, "bites land on its front");
  model.dispose();
});

test("Burst Balsam: planting, idling, alert and every damage level keep finite transforms", () => {
  const clock = { t: 0 };
  const model = new BurstBalsamModel(0);
  model.playPlanting();
  run(model, 1.6, clock);
  model.poke();
  model.setAlert(new Vector3(2.5, 0.6, 0));
  run(model, 1, clock);
  model.setAlert(null);
  for (const hp of [0.8, 0.6, 0.4, 0.2, 0.05]) {
    model.setHealth(hp);
    model.hurt();
    run(model, 0.8, clock);
  }
  model.setHealth(1);
  run(model, 0.5, clock);
  assert.ok(model.ready);
  model.dispose();
});

test("Burst Balsam: ignite swells the pods over the fuse, then the burst leaves nothing behind", () => {
  const clock = { t: 0 };
  const model = new BurstBalsamModel(0);
  model.settle();
  run(model, 0.3, clock);
  const pods = model.root.getObjectByName("pods") as Mesh;
  const podBounds = () => {
    model.root.updateMatrixWorld(true);
    return new Box3().setFromObject(pods, true);
  };
  const before = podBounds();
  assert.equal(model.ignite(), BURST_BALSAM.combat.burst!.fuse);
  assert.ok(model.igniting);
  assert.equal(model.ignite(), 0, "a lit fuse cannot be lit again");
  run(model, 0.85, clock);
  const after = podBounds();
  const width = (box: Box3) => Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  assert.ok(width(after) > width(before) * 1.25, `pods swell: ${width(before).toFixed(2)} -> ${width(after).toFixed(2)}`);
  assert.ok(model.glow > 0.4, "the pods glow hot");

  const origin = new Vector3();
  assert.ok(model.getBurstOrigin(origin));
  assert.ok(Math.abs(origin.x) < 0.5 && Math.abs(origin.z) < 0.5 && origin.y > 0.3 && origin.y < 1.6, "burst from the pod cluster");

  model.detonate();
  assert.ok(model.spent);
  assert.ok(!model.ready);
  assert.ok(!model.finished);
  run(model, 0.85, clock);
  assert.ok(model.finished);
  assert.equal(visibleStats(model).meshes, 0, "nothing is left standing");
  assert.equal(model.ignite(), 0, "a spent plant cannot be lit");
  model.dispose();
});

test("Burst Balsam: defeat wilts it into the soil without a burst", () => {
  const clock = { t: 0 };
  const model = new BurstBalsamModel(0);
  model.settle();
  model.setHealth(0.2);
  run(model, 1, clock);
  model.die();
  assert.equal(model.ignite(), 0, "dying plants do not explode");
  run(model, 3, clock);
  assert.ok(model.finished);
  assert.ok(!model.spent);
  model.dispose();
});

test("Burst Balsam: settle is deterministic and dispose removes the model", () => {
  const a = new BurstBalsamModel(3);
  const b = new BurstBalsamModel(3);
  a.motion = b.motion = 0;
  a.settle();
  b.settle();
  const pose = (m: BurstBalsamModel) => {
    const out: number[] = [];
    m.root.updateMatrixWorld(true);
    m.root.traverse((o) => out.push(...o.matrixWorld.elements));
    return out;
  };
  const pa = pose(a);
  const pb = pose(b);
  assert.equal(pa.length, pb.length);
  pa.forEach((v, i) => assert.ok(Math.abs(v - pb[i]!) < 1e-9));
  const parent = new Group();
  parent.add(a.root);
  a.dispose();
  assert.equal(a.root.parent, null);
  b.dispose();
});
