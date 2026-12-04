import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Group, type Mesh, type Object3D, SkinnedMesh, Vector3 } from "three";
import { createSamaraGeometry, samaraPairGeometry } from "../src/combat/looks/samara.ts";
import { MAPLE_CYCLONE, MapleCycloneModel } from "../src/plants/species/mapleCyclone.ts";

const STEP = 1 / 60;

const visibleStats = (model: MapleCycloneModel) => {
  let tris = 0;
  let meshes = 0;
  model.root.traverse((o) => {
    // Only what is drawn counts.
    if ((o as Mesh).isMesh && o.visible) {
      meshes++;
      const g = (o as Mesh).geometry;
      const count = g.index ? g.index.count : g.attributes.position!.count;
      tris += Math.min(count, g.drawRange.count) / 3;
    }
  });
  return { tris, meshes };
};

const finite = (model: MapleCycloneModel) => {
  let ok = true;
  model.root.traverse((o: Object3D) => {
    const values = [o.position.x, o.position.y, o.position.z, o.scale.x, o.scale.y, o.scale.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w];
    if (!values.every(Number.isFinite)) ok = false;
  });
  return ok && Number.isFinite(model.foliage) && Number.isFinite(model.samaras);
};

/** Everything drawn, in world space, with the bones applied (precise, so the skinned crown counts where it is). */
const bounds = (model: MapleCycloneModel) => {
  model.root.scale.setScalar(MAPLE_CYCLONE.fieldScale ?? 1);
  model.root.updateMatrixWorld(true);
  return new Box3().setFromObject(model.root, true);
};

/** A little clock that drives a model at 60 fps and checks every frame stays finite. */
const driver = (model: MapleCycloneModel) => {
  let t = 0;
  return (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      t += STEP;
      each?.();
      model.update(STEP, t);
      assert.ok(finite(model), `no NaN transforms at ${t.toFixed(2)} s`);
    }
  };
};

const heldScale = (model: MapleCycloneModel) => model.root.getObjectByName("held")!.scale.x;

test("Maple Cyclone: 150 energy, 8 s card, 100 health, samaras that boomerang down the lane", () => {
  assert.equal(MAPLE_CYCLONE.id, "maple-cyclone");
  assert.equal(MAPLE_CYCLONE.name, "Maple Cyclone");
  assert.ok(MAPLE_CYCLONE.blurb.length > 10);
  assert.deepEqual(MAPLE_CYCLONE.seed, { cost: 150, cooldown: 8 });
  assert.equal(MAPLE_CYCLONE.combat.maxHealth, 100);
  assert.deepEqual(MAPLE_CYCLONE.combat.attack, {
    damage: 14,
    interval: 2.6,
    projectileSpeed: 8.5,
    projectile: "samara",
    boomerang: { range: 12 },
  });
  assert.equal(MAPLE_CYCLONE.combat.burst, undefined);
  assert.equal(MAPLE_CYCLONE.production, undefined);
  assert.ok(MAPLE_CYCLONE.hitVolumes.length > 0);
  assert.ok(MAPLE_CYCLONE.createModel() instanceof MapleCycloneModel);
});

test("the model is a detailed, skinned character on a draw-call budget", () => {
  const model = new MapleCycloneModel(0);
  const { tris, meshes } = visibleStats(model);
  console.log(`maple cyclone: ${meshes} meshes, ${Math.round(tris)} triangles`);
  assert.ok(tris >= 8000, "not a primitive placeholder");
  assert.ok(tris <= 24000, "light enough to fill a lawn on a phone");
  assert.ok(meshes <= 8, "eight draw calls or fewer per plant");
  const names = new Set<string>();
  model.root.traverse((o) => names.add(o.name));
  for (const part of ["soil", "body", "leaves", "eyes", "pupils", "lids", "crown", "held", "muzzle", "glint"]) assert.ok(names.has(part), `has ${part}`);
  let skinned = 0;
  model.root.traverse((o) => (skinned += o instanceof SkinnedMesh ? 1 : 0));
  assert.ok(skinned >= 2, "trunk and leaves bend together on one skeleton");
  assert.equal(model.root.getObjectByName("glint")!.visible, false, "the glint only shows with a samara in hand");
  model.dispose();
});

test("plants share geometry, so a full lawn does not duplicate buffers", () => {
  const a = new MapleCycloneModel(0);
  const b = new MapleCycloneModel(2);
  const buffers = (m: MapleCycloneModel) => {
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
  const model = new MapleCycloneModel(1);
  const box = bounds(model);
  console.log(`maple cyclone bounds: ${box.min.toArray().map((v) => v.toFixed(2))} → ${box.max.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(box.min.y > -0.08, `nothing sinks below the soil (${box.min.y.toFixed(2)})`);
  assert.ok(box.max.y >= 1.3 && box.max.y <= 1.9, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.25, `footprint ${v.toFixed(2)} stays on its tile`);
  // `front` is where its frontmost part really is (zombies stand their reach beyond it).
  assert.ok(Math.abs(box.max.x - MAPLE_CYCLONE.combat.front) < 0.08, `front ${MAPLE_CYCLONE.combat.front} vs measured ${box.max.x.toFixed(2)}`);
});

test("the throw: a samara glints in the hand through the wind-up, then leaves ahead of the plant, heading down the lane", () => {
  const model = new MapleCycloneModel(0);
  const position = new Vector3();
  const direction = new Vector3();
  assert.ok(model.getMuzzle(position, direction));
  assert.ok(direction.x > 0.99, `direction ${direction.toArray()}`);
  assert.ok(heldScale(model) < 0.05, "no samara in hand at rest");
  model.setAlert(new Vector3(5, 0.6, 0));
  const windup = model.attack();
  assert.ok(windup >= 0.3 && windup <= 0.4, `wind-up ${windup}`);
  let t = 0;
  let glint = false;
  let held = 0;
  while (t < windup - STEP) {
    t += STEP;
    model.update(STEP, t);
    glint ||= model.root.getObjectByName("glint")!.visible;
    held = Math.max(held, heldScale(model));
    // Whatever the hand is doing, the samara always sets off down the lane.
    assert.ok(model.getMuzzle(position, direction));
    assert.ok(direction.x > 0.99);
  }
  assert.ok(glint, "the samara glints in the hand");
  assert.ok(held > 0.9, "the samara pops into the hand");
  // At the release the arm has whipped round: the samara leaves in front of the plant, above the soil, near the lane's centre.
  model.update(1 / 30, t + 1 / 30);
  assert.ok(model.getMuzzle(position, direction));
  console.log(`release point: ${position.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(position.x > 0.35 && position.y > 0.3, `release point ${position.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(position.z) < 0.4, "close to the lane's centre line");
  assert.ok(direction.x > 0.99);
  // Follow-through, then the hand is empty again until the samara comes home.
  let tt = t + 1 / 30;
  for (let i = 0; i < 90; i++) model.update(STEP, (tt += STEP));
  assert.ok(heldScale(model) < 0.05, "thrown: the hand is empty");
  model.dispose();
});

test("catching the samara on its way back: a snatch, a twirl and a pleased look", () => {
  const model = new MapleCycloneModel(0);
  const run = driver(model);
  run(0.5);
  model.catchShot();
  assert.ok(model.isAnimating);
  let held = 0;
  let glint = false;
  const spins = new Set<string>();
  run(0.6, () => {
    held = Math.max(held, heldScale(model));
    glint ||= model.root.getObjectByName("glint")!.visible;
    spins.add(model.root.getObjectByName("held")!.quaternion.y.toFixed(2));
  });
  assert.ok(held > 0.9, "the samara is in its hand");
  assert.ok(glint, "it glints as it is caught");
  assert.ok(spins.size > 10, "twirled on the fingertips");
  run(0.8);
  assert.ok(heldScale(model) < 0.05, "tucked away afterwards");
});

test("damage shows without numbers: leaves drop, samaras fall, the bark is nicked", () => {
  const fresh = new MapleCycloneModel(0);
  assert.equal(fresh.foliage, 1, "a full crown when healthy");
  assert.equal(fresh.samaras, 3, "every samara cluster hangs in the crown");
  assert.equal(fresh.nicks, 0, "unmarked bark");
  const levels = [1, 0.75, 0.5, 0.25, 0.05].map((health) => {
    const model = new MapleCycloneModel(0);
    model.setHealth(health);
    model.settle();
    assert.ok(finite(model));
    return { foliage: model.foliage, samaras: model.samaras, nicks: model.nicks };
  });
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i]!.foliage < levels[i - 1]!.foliage, `fewer leaves as health drops (${levels.map((l) => l.foliage.toFixed(2)).join(", ")})`);
    assert.ok(levels[i]!.samaras <= levels[i - 1]!.samaras && levels[i]!.nicks >= levels[i - 1]!.nicks);
  }
  assert.ok(levels[2]!.foliage < 0.75 && levels[2]!.samaras < 3 && levels[2]!.nicks >= 2, "half eaten: thinning crown, samaras gone, bark bitten");
  assert.ok(levels[4]!.foliage < 0.1 && levels[4]!.samaras === 0 && levels[4]!.nicks === 4, "nearly gone: bare twigs");
  // Fallen leaves end up lying round its feet, not floating.
  const bare = new MapleCycloneModel(0);
  bare.setHealth(0.05);
  bare.settle();
  bare.root.updateMatrixWorld(true);
  const p = new Vector3();
  let lying = 0;
  bare.root.traverse((o) => {
    if (o.name.startsWith("leaf-")) {
      o.getWorldPosition(p);
      if (p.y < 0.2 && Math.hypot(p.x, p.z) < 0.6) lying++;
    }
  });
  assert.ok(lying > 20, `fallen leaves lie on the ground (${lying})`);
  // Damage also shows over time after a bite, and healing grows the crown back.
  const model = new MapleCycloneModel(1);
  const run = driver(model);
  model.setHealth(0.3);
  model.hurt();
  run(3);
  assert.ok(model.foliage < 0.5, `leaves fall after a bite (${model.foliage.toFixed(2)})`);
  model.setHealth(1);
  model.settle();
  assert.equal(model.foliage, 1, "healed: the leaves are back");
  assert.equal(model.samaras, 3);
  assert.equal(model.nicks, 0);
});

test("planting, idling, alert, attacks, catches, pokes, bites, every damage level and defeat keep finite transforms", () => {
  const model = new MapleCycloneModel(2);
  const run = driver(model);
  model.playPlanting();
  assert.ok(model.isAnimating && !model.ready, "sprouting");
  run(0.3);
  assert.equal(model.root.getObjectByName("pupils")!.visible, false, "a seedling sleeps until it has sprouted");
  run(0.6);
  run(3);
  assert.ok(model.ready, "grown");
  assert.equal(model.root.getObjectByName("pupils")!.visible, true, "awake");
  run(2);
  const zombie = new Vector3(4, 0.6, 0);
  model.setAlert(zombie);
  run(1, () => model.setAlert(zombie));
  for (let shot = 0; shot < 3; shot++) {
    assert.ok(model.attack() > 0);
    run(1.2, () => model.setAlert(zombie));
    model.catchShot();
    run(1.4, () => model.setAlert(zombie));
  }
  // A throw straight after a catch, and a catch in the middle of a throw.
  model.catchShot();
  run(0.2);
  model.attack();
  run(0.2);
  model.catchShot();
  run(1.2);
  model.poke();
  assert.ok(model.isAnimating, "a poke sets it spinning");
  run(2);
  model.hurt();
  assert.ok(model.isAnimating, "flinches when bitten");
  for (const health of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.02]) {
    model.setHealth(health);
    model.hurt();
    run(0.5, () => model.setAlert(zombie));
    model.attack();
    run(0.6);
  }
  model.setAlert(null);
  model.die();
  assert.ok(model.dying);
  assert.equal(model.attack(), 0, "a defeated plant cannot throw");
  let steps = 0;
  while (!model.finished && steps++ < 600) run(STEP);
  assert.ok(model.finished, "the defeat animation ends");
  run(0.5);
  model.dispose();
});

test("idle settles down between flourishes", () => {
  const model = new MapleCycloneModel(0);
  const run = driver(model);
  model.poke();
  run(2.2);
  model.attack();
  run(1.5);
  // Nothing left playing except, at most, a samara cluster's occasional twirl.
  let quiet = false;
  for (let i = 0; i < 20 && !quiet; i++) {
    run(0.5);
    quiet = !model.isAnimating;
  }
  assert.ok(quiet, "comes to rest");
});

test("settling is deterministic and dispose removes the plant", () => {
  for (const health of [1, 0.6, 0.15]) {
    const a = new MapleCycloneModel(1);
    const b = new MapleCycloneModel(1);
    a.setHealth(health);
    b.setHealth(health);
    a.settle();
    b.settle();
    const pose = (m: MapleCycloneModel) => {
      const values: number[] = [];
      m.root.traverse((o) => values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()));
      return values.concat(m.foliage, m.samaras, m.nicks);
    };
    assert.deepEqual(pose(a), pose(b));
    // Settling twice gives the same pose too.
    const first = pose(a);
    a.settle();
    assert.deepEqual(pose(a), first);
  }
  const holder = new MapleCycloneModel(0);
  const group = new Group();
  group.add(holder.root);
  assert.equal(holder.root.parent, group);
  holder.dispose();
  assert.equal(holder.root.parent, null, "removed from the scene");
});

test("the samara shot: a light, flat, vertex-coloured pair of winged seeds about 0.7 across", () => {
  const g = createSamaraGeometry();
  const tris = (g.index ? g.index.count : g.attributes.position!.count) / 3;
  console.log(`samara: ${tris} triangles`);
  assert.ok(tris >= 150 && tris <= 600, `${tris} triangles`);
  assert.ok(g.attributes.color, "vertex colours");
  assert.ok(g.attributes.normal, "lit");
  g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new Vector3());
  // ProjectileSystem draws it 1.12× wider along X.
  assert.ok(size.x * 1.12 > 0.6 && size.x * 1.12 < 0.8, `span ${size.x.toFixed(2)}`);
  assert.ok(size.y < 0.15, "flat, so it spins like a boomerang");
  assert.ok(size.z < size.x * 0.5);
  // Spinning about the seeds: the pair is centred on the origin across its span.
  assert.ok(Math.abs(g.boundingBox!.min.x + g.boundingBox!.max.x) < 0.02);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) assert.ok(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)));
  const low = samaraPairGeometry("low");
  assert.ok(low.index!.count / 3 < tris / 2, "a cheaper version hangs in the crown");
});
