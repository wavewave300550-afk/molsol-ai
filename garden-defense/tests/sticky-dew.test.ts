import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, type Mesh, type Object3D, SkinnedMesh, Vector3 } from "three";
import { STICKY_DEW, StickyDewModel } from "../src/plants/species/stickyDew.ts";

const visibleStats = (model: StickyDewModel) => {
  let tris = 0;
  let meshes = 0;
  model.root.traverse((o) => {
    // Only what is drawn counts (the loaded glob stays hidden until it winds up a shot).
    if ((o as Mesh).isMesh && o.visible) {
      meshes++;
      const g = (o as Mesh).geometry;
      const count = g.index ? g.index.count : g.attributes.position!.count;
      tris += Math.min(count, g.drawRange.count) / 3;
    }
  });
  return { tris, meshes };
};

const finite = (model: StickyDewModel) => {
  let ok = true;
  model.root.traverse((o: Object3D) => {
    const values = [o.position.x, o.position.y, o.position.z, o.scale.x, o.scale.y, o.scale.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w];
    if (!values.every(Number.isFinite)) ok = false;
  });
  return ok && Number.isFinite(model.dew);
};

/** Everything drawn, in world space, with the bones applied (precise, so the skinned leaves count where they are). */
const bounds = (model: StickyDewModel) => {
  model.root.scale.setScalar(STICKY_DEW.fieldScale ?? 1);
  model.root.updateMatrixWorld(true);
  return new Box3().setFromObject(model.root, true);
};

test("Sticky Dew: 125 energy, 7 s card, 100 health, low-damage sticky globs that slow", () => {
  assert.equal(STICKY_DEW.id, "sticky-dew");
  assert.equal(STICKY_DEW.name, "Sticky Dew");
  assert.ok(STICKY_DEW.blurb.length > 10);
  assert.deepEqual(STICKY_DEW.seed, { cost: 125, cooldown: 7 });
  assert.equal(STICKY_DEW.combat.maxHealth, 100);
  assert.deepEqual(STICKY_DEW.combat.attack, {
    damage: 8,
    interval: 1.7,
    projectileSpeed: 9,
    projectile: "dew",
    slow: { speed: 0.5, biteInterval: 1.6, duration: 4 },
  });
  assert.equal(STICKY_DEW.combat.burst, undefined);
  assert.equal(STICKY_DEW.production, undefined);
  assert.ok(STICKY_DEW.hitVolumes.length > 0);
  assert.ok(STICKY_DEW.createModel() instanceof StickyDewModel);
});

test("the model is a detailed, skinned character on a draw-call budget", () => {
  const model = new StickyDewModel(0);
  const { tris, meshes } = visibleStats(model);
  console.log(`sticky dew: ${meshes} meshes, ${Math.round(tris)} triangles`);
  assert.ok(tris >= 8000, "not a primitive placeholder");
  assert.ok(tris <= 26000, "light enough to fill a lawn on a phone");
  assert.ok(meshes <= 8, "eight draw calls or fewer per plant");
  const names = new Set<string>();
  model.root.traverse((o) => names.add(o.name));
  for (const part of ["soil", "leaves", "tentacles", "dew", "eyes", "pupils", "lids", "head", "muzzle", "glob"]) assert.ok(names.has(part), `has ${part}`);
  let skinned = 0;
  model.root.traverse((o) => (skinned += o instanceof SkinnedMesh ? 1 : 0));
  assert.ok(skinned >= 3, "leaves, tentacles and dew bend together on one skeleton");
  model.dispose();
});

test("plants share geometry, so a full lawn does not duplicate buffers", () => {
  const a = new StickyDewModel(0);
  const b = new StickyDewModel(2);
  const buffers = (m: StickyDewModel) => {
    const list: unknown[] = [];
    m.root.traverse((o) => {
      if ((o as Mesh).isMesh) list.push((o as Mesh).geometry.attributes.position);
    });
    return list;
  };
  const left = buffers(a);
  const right = buffers(b);
  assert.equal(left.length, right.length);
  left.forEach((buffer, i) => assert.equal(buffer, right[i]));
});

test("it fits its tile and stands at a readable height", () => {
  const model = new StickyDewModel(1);
  const box = bounds(model);
  console.log(`sticky dew bounds: ${box.min.toArray().map((v) => v.toFixed(2))} → ${box.max.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(box.min.y > -0.06, `nothing sinks below the soil (${box.min.y.toFixed(2)})`);
  assert.ok(box.max.y >= 1.2 && box.max.y <= 1.8, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.2, `footprint ${v.toFixed(2)} stays on its tile`);
  // `front` is where its frontmost part really is (zombies stand their reach beyond it).
  assert.ok(Math.abs(box.max.x - STICKY_DEW.combat.front) < 0.12, `front ${STICKY_DEW.combat.front} vs measured ${box.max.x.toFixed(2)}`);
});

test("the shot leaves the throwing leaf's tip, heading down the lane", () => {
  const model = new StickyDewModel(0);
  const position = new Vector3();
  const direction = new Vector3();
  assert.ok(model.getMuzzle(position, direction));
  assert.ok(direction.x > 0.9, `direction ${direction.toArray()}`);
  assert.ok(Math.abs(direction.z) < 0.2);
  const windup = model.attack();
  assert.ok(windup > 0 && windup < 0.8, `wind-up ${windup}`);
  // Through the wind-up the glob beads up at the tip...
  let t = 0;
  let globSeen = false;
  while (t < windup - 1 / 60) {
    t += 1 / 60;
    model.update(1 / 60, t);
    globSeen ||= model.root.getObjectByName("glob")!.visible;
  }
  assert.ok(globSeen, "a glob beads up on the leaf tip");
  // ...and when it lets go, the leaf has flicked forward: the glob leaves ahead of the plant, above the soil.
  model.update(1 / 30, t + 1 / 30);
  assert.ok(model.getMuzzle(position, direction));
  assert.ok(position.x > 0.35 && position.y > 0.3, `release point ${position.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(position.z) < 0.4, "close to the lane's centre line");
  assert.ok(direction.x > 0.9);
  assert.equal(model.root.getObjectByName("glob")!.visible, false, "the glob has gone with the shot");
});

test("the dew dries up and the tentacles go bald as it is eaten", () => {
  const fresh = new StickyDewModel(0);
  assert.equal(fresh.dew, 1, "every droplet beads up on a healthy plant");
  const levels = [1, 0.75, 0.5, 0.25, 0.05].map((health) => {
    const model = new StickyDewModel(0);
    model.setHealth(health);
    model.settle();
    assert.ok(finite(model));
    return model.dew;
  });
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i]! < levels[i - 1]!, `fewer droplets as health drops (${levels.join(", ")})`);
  assert.ok(levels[2]! < 0.7, "half eaten, much of the dew has dried");
  assert.ok(levels[4]! < 0.05, "nearly gone, the leaves are dry");
  // Wilting also shows over time, not only at once.
  const model = new StickyDewModel(1);
  model.setHealth(0.3);
  let t = 0;
  for (let i = 0; i < 180; i++) model.update(1 / 60, (t += 1 / 60));
  assert.ok(model.dew < 0.35, `dried up after a bite (${model.dew.toFixed(2)})`);
});

test("planting, idling, alert, attacking, flinching, wilting and dying keep finite transforms", () => {
  const model = new StickyDewModel(2);
  let t = 0;
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      t += 1 / 60;
      each?.();
      model.update(1 / 60, t);
      assert.ok(finite(model), `no NaN transforms at ${t.toFixed(2)} s`);
    }
  };
  model.playPlanting();
  assert.ok(model.isAnimating && !model.ready, "sprouting");
  run(0.6);
  run(3);
  assert.ok(model.ready, "grown");
  assert.equal(model.isAnimating, false, "growth settles");
  run(2);
  const zombie = new Vector3(4, 0.6, 0);
  model.setAlert(zombie);
  run(1);
  for (let shot = 0; shot < 3; shot++) {
    assert.ok(model.attack() > 0);
    run(0.9, () => model.setAlert(zombie));
  }
  model.poke();
  assert.ok(model.isAnimating, "a poke wobbles it");
  run(1);
  model.hurt();
  assert.ok(model.isAnimating, "flinches when bitten");
  for (const health of [0.8, 0.6, 0.4, 0.2, 0.05]) {
    model.setHealth(health);
    model.hurt();
    run(0.5);
  }
  model.setAlert(null);
  model.die();
  assert.ok(model.dying);
  assert.equal(model.attack(), 0, "a dying plant cannot shoot");
  let steps = 0;
  while (!model.finished && steps++ < 600) run(1 / 60);
  assert.ok(model.finished, "the defeat animation ends");
  model.dispose();
});

test("settling is deterministic and dispose removes the plant", () => {
  const a = new StickyDewModel(1);
  const b = new StickyDewModel(1);
  a.setHealth(0.6);
  b.setHealth(0.6);
  a.settle();
  b.settle();
  const pose = (m: StickyDewModel) => {
    const values: number[] = [];
    m.root.traverse((o) => values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()));
    return values.concat(m.dew);
  };
  assert.deepEqual(pose(a), pose(b));
  const holder = new StickyDewModel(0);
  const group = new SkinnedMesh(); // any parent object will do
  group.add(holder.root);
  assert.equal(holder.root.parent, group);
  holder.dispose();
  assert.equal(holder.root.parent, null, "removed from the scene");
});
