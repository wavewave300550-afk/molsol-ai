import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, type Mesh, type Object3D, type ShaderMaterial, SkinnedMesh, Vector3 } from "three";
import { SHY_MIMOSA, ShyMimosaModel } from "../src/plants/species/shyMimosa.ts";

const STEP = 1 / 60;

/** True if the object and all its parents are visible. */
const shown = (o: Object3D) => {
  for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

const visibleStats = (model: ShyMimosaModel) => {
  let tris = 0;
  let meshes = 0;
  model.root.traverse((o) => {
    if ((o as Mesh).isMesh && shown(o)) {
      meshes++;
      const g = (o as Mesh).geometry;
      const count = g.index ? g.index.count : g.attributes.position!.count;
      tris += Math.min(count, g.drawRange.count) / 3;
    }
  });
  return { tris, meshes };
};

const finite = (model: ShyMimosaModel) => {
  let ok = true;
  model.root.traverse((o: Object3D) => {
    const values = [o.position.x, o.position.y, o.position.z, o.scale.x, o.scale.y, o.scale.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w];
    if (!values.every(Number.isFinite)) ok = false;
  });
  return ok && Number.isFinite(model.leafletOpenness) && Number.isFinite(model.leafletsLeft);
};

/** World bounds of what is drawn (the hidden shield excluded), with the bones applied, at lawn scale. */
const plantBounds = (model: ShyMimosaModel) => {
  model.root.scale.setScalar(SHY_MIMOSA.fieldScale ?? 1);
  model.root.updateMatrixWorld(true);
  const box = new Box3();
  const v = new Vector3();
  model.root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !shown(o)) return;
    const pos = mesh.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) box.expandByPoint(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld));
  });
  return box;
};

const runner = (model: ShyMimosaModel) => {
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

const shield = (model: ShyMimosaModel) => model.root.getObjectByName("shield") as Mesh;

test("Shy Mimosa: 100 energy, 18 s card, 260 health, a shield that shoves zombies back, no attack", () => {
  assert.equal(SHY_MIMOSA.id, "shy-mimosa");
  assert.equal(SHY_MIMOSA.name, "Shy Mimosa");
  assert.ok(SHY_MIMOSA.blurb.length > 10 && !SHY_MIMOSA.blurb.includes("\n"), "a one-line blurb");
  assert.deepEqual(SHY_MIMOSA.seed, { cost: 100, cooldown: 18 });
  assert.equal(SHY_MIMOSA.combat.maxHealth, 260);
  assert.deepEqual(SHY_MIMOSA.combat.shield, { duration: 3, recharge: 14, push: 2.4, reach: 2.6, rows: 1, stun: 0.8 });
  assert.equal(SHY_MIMOSA.combat.attack, undefined, "it never shoots");
  assert.equal(SHY_MIMOSA.combat.reflect, undefined);
  assert.equal(SHY_MIMOSA.combat.burst, undefined);
  assert.equal(SHY_MIMOSA.combat.devour, undefined);
  assert.equal(SHY_MIMOSA.production, undefined);
  assert.ok(SHY_MIMOSA.hitVolumes.length > 0);
  assert.ok(SHY_MIMOSA.createModel() instanceof ShyMimosaModel);
  const model = new ShyMimosaModel(0);
  const position = new Vector3();
  assert.equal(model.getMuzzle(position, new Vector3()), false, "no muzzle");
});

test("the model is a detailed, skinned character on a draw-call budget, shield or not", () => {
  const model = new ShyMimosaModel(0);
  const idle = visibleStats(model);
  console.log(`shy mimosa: ${idle.meshes} meshes, ${Math.round(idle.tris)} triangles idle, ${model.leafletCount} leaflets`);
  assert.ok(idle.tris >= 8000, "not a primitive placeholder");
  assert.ok(idle.tris <= 24000, "light enough to fill a lawn on a phone");
  assert.ok(idle.meshes <= 8, "eight draw calls or fewer per plant");
  assert.ok(model.leafletCount >= 600, "a proper coat of tiny leaflets");
  assert.equal(shield(model).visible, false, "no shield until it is bitten");
  const names = new Set<string>();
  model.root.traverse((o) => names.add(o.name));
  for (const part of ["soil", "body", "leaflets", "shield", "eyes", "pupils", "lids", "head", "neck"]) assert.ok(names.has(part), `has ${part}`);
  const skinned: SkinnedMesh[] = [];
  model.root.traverse((o) => o instanceof SkinnedMesh && skinned.push(o));
  assert.ok(skinned.length >= 2, "body and leaflets are skinned");
  assert.ok(skinned.every((s) => s.skeleton === skinned[0]!.skeleton), "on one shared skeleton");
  // With the shield up it is still within budget.
  const run = runner(model);
  model.shelter(3, 11);
  run(1);
  const up = visibleStats(model);
  console.log(`shy mimosa: ${up.meshes} meshes, ${Math.round(up.tris)} triangles with the shield up`);
  assert.ok(shield(model).visible);
  assert.ok(up.tris <= 24000 && up.meshes <= 8);
  const dome = shield(model).material as ShaderMaterial;
  assert.ok(dome.transparent && !dome.depthWrite, "a see-through bubble that never hides what is behind it");
  model.dispose();
});

test("plants share geometry, so a full lawn does not duplicate buffers", () => {
  const a = new ShyMimosaModel(0);
  const b = new ShyMimosaModel(2);
  const buffers = (m: ShyMimosaModel) => {
    const list: unknown[] = [];
    m.root.traverse((o) => {
      if ((o as Mesh).isMesh) list.push((o as Mesh).geometry);
    });
    return list;
  };
  const left = buffers(a);
  const right = buffers(b);
  assert.equal(left.length, right.length);
  left.forEach((geometry, i) => assert.equal(geometry, right[i]));
});

test("it fits its tile, stands at a readable height, and `front` is its measured front", () => {
  const model = new ShyMimosaModel(1);
  const box = plantBounds(model);
  console.log(`shy mimosa bounds: ${box.min.toArray().map((v) => v.toFixed(2))} → ${box.max.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(box.min.y > -0.06, `nothing sinks below the soil (${box.min.y.toFixed(2)})`);
  assert.ok(box.max.y >= 1.2 && box.max.y <= 1.8, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) <= 1.25, `footprint ${v.toFixed(2)} stays on its tile`);
  assert.ok(Math.abs(box.max.x - SHY_MIMOSA.combat.front) < 0.03, `front ${SHY_MIMOSA.combat.front} vs measured ${box.max.x.toFixed(3)}`);
  // The shield dome stays within about 1.5 of the tile centre, even as it blooms and pops.
  const run = runner(model);
  model.shelter(3, 11);
  let widest = 0;
  run(3, () => {
    const dome = shield(model);
    if (!dome.visible) return;
    model.root.updateMatrixWorld(true);
    const b = new Box3().setFromObject(dome);
    widest = Math.max(widest, b.max.x, -b.min.x, b.max.z, -b.min.z);
  });
  assert.ok(widest > 1.0 && widest <= 1.55, `shield radius ${widest.toFixed(2)}`);
});

test("a bite folds every leaflet shut in a quick cascade, and they reopen slowly by the end", () => {
  const model = new ShyMimosaModel(0);
  const run = runner(model);
  run(1);
  assert.equal(model.leafletOpenness, 1, "wide open and ready");
  model.shelter(3, 11);
  const curve: number[] = [];
  run(0.15);
  curve.push(model.leafletOpenness);
  run(0.15);
  curve.push(model.leafletOpenness);
  run(0.5);
  curve.push(model.leafletOpenness);
  assert.ok(curve[0]! > curve[1]! && curve[1]! > curve[2]!, `a cascade, not a switch (${curve.map((v) => v.toFixed(2))})`);
  assert.ok(curve[0]! < 1 && curve[1]! > 0.05, "already folding, not yet shut");
  assert.ok(curve[2]! < 0.02, `folded shut within the first second (${curve[2]!.toFixed(3)})`);
  run(2.1); // 2.9 s: still sheltering
  assert.ok(model.leafletOpenness < 0.05, "stays folded while the shield is up");
  // Reopening: slow and gradual over the recovery.
  const recovery: number[] = [];
  for (let i = 0; i < 11; i++) {
    run(1);
    recovery.push(model.leafletOpenness);
  }
  console.log(`reopening: ${recovery.map((v) => v.toFixed(2)).join(" ")}`);
  assert.ok(recovery[2]! < 0.6, "still mostly folded early in the recovery");
  const half = recovery[5]!;
  assert.ok(half > 0.2 && half < 0.85, `about halfway open halfway through (${half.toFixed(2)})`);
  for (let i = 1; i < recovery.length; i++) assert.ok(recovery[i]! >= recovery[i - 1]! - 0.05, "reopening keeps going (a little hesitation allowed)");
  run(0.3);
  assert.ok(model.leafletOpenness > 0.995, `fully open at the end (${model.leafletOpenness.toFixed(3)})`);
  assert.ok(model.ready);
  assert.equal(model.isAnimating, false, "settled once it is ready again");
});

test("the shield is up for its duration only, and ripples when a bite bounces off", () => {
  const model = new ShyMimosaModel(0);
  const run = runner(model);
  run(0.5);
  assert.equal(shield(model).visible, false);
  model.shelter(3, 11);
  run(0.05);
  assert.ok(shield(model).visible, "it blooms at once");
  run(1);
  assert.ok(shield(model).visible);
  const uniforms = (shield(model).material as ShaderMaterial).uniforms;
  model.shieldHit();
  run(STEP);
  assert.ok(uniforms.uHit!.value > 0.8, "the bubble ripples where it was hit");
  assert.ok(model.isAnimating);
  run(0.6);
  assert.equal(uniforms.uHit!.value, 0, "and settles");
  run(1.2); // 2.9 s
  assert.ok(shield(model).visible, "still up just before the end");
  run(0.2); // 3.1 s
  assert.equal(shield(model).visible, false, "gone once the shield time is over");
  run(12);
  assert.equal(shield(model).visible, false);
});

test("a poke is a quick, cute mini fold that reopens", () => {
  const model = new ShyMimosaModel(0);
  const run = runner(model);
  run(1);
  model.poke();
  let lowest = 1;
  run(0.6, () => (lowest = Math.min(lowest, model.leafletOpenness)));
  assert.ok(lowest < 0.9 && lowest > 0.2, `folds a little, not all the way (${lowest.toFixed(2)})`);
  run(1.6);
  assert.ok(model.leafletOpenness > 0.995, "open again quickly");
});

test("it sprouts with its leaves folded and opens them by the end of planting", () => {
  const model = new ShyMimosaModel(0);
  const run = runner(model);
  model.playPlanting();
  assert.ok(model.isAnimating && !model.ready, "sprouting");
  run(0.8);
  assert.ok(model.leafletOpenness < 0.05, "leaves folded as it sprouts");
  run(0.95);
  assert.ok(model.ready, "grown within 1.3–1.8 s");
  assert.ok(model.leafletOpenness > 0.95, `opened shyly (${model.leafletOpenness.toFixed(2)})`);
  run(3);
  assert.equal(model.isAnimating, false, "growth settles");
});

test("damage shows on the model: leaflets drop off as it is eaten", () => {
  const fresh = new ShyMimosaModel(0);
  assert.equal(fresh.leafletsLeft, 1, "every leaflet on a healthy plant");
  const levels = [1, 0.75, 0.5, 0.25, 0.05].map((health) => {
    const model = new ShyMimosaModel(0);
    model.setHealth(health);
    model.settle();
    assert.ok(finite(model));
    return model.leafletsLeft;
  });
  for (let i = 1; i < levels.length; i++) assert.ok(levels[i]! < levels[i - 1]!, `fewer leaflets as health drops (${levels.map((v) => v.toFixed(2)).join(", ")})`);
  assert.ok(levels[2]! < 0.8 && levels[2]! > 0.3, "half eaten, it has lost a good share");
  assert.ok(levels[4]! < 0.15, "nearly gone, nearly bare");
  // And gradually after a bite, not all at once.
  const model = new ShyMimosaModel(1);
  model.setHealth(0.3);
  model.update(STEP, STEP);
  const right = model.leafletsLeft;
  const run = runner(model);
  run(3);
  assert.ok(model.leafletsLeft < right, "leaflets keep falling after the bite");
});

test("planting, idle, poke, alert, shelter, shield hits, bites, every damage level and defeat stay finite", () => {
  const model = new ShyMimosaModel(2);
  const run = runner(model);
  model.playPlanting();
  run(3);
  assert.ok(model.ready);
  run(12); // idle: glances, shivers
  model.poke();
  run(1.5);
  const zombie = new Vector3(4, 0.6, 0.2);
  model.setAlert(zombie);
  run(1.5, () => model.setAlert(zombie));
  model.shelter(3, 11);
  run(1, () => model.setAlert(zombie));
  model.shieldHit();
  run(0.4);
  model.shieldHit();
  model.poke();
  run(2);
  for (const health of [0.85, 0.65, 0.45, 0.25, 0.08]) {
    model.setHealth(health);
    model.hurt(); // bitten while recovering
    run(0.7);
  }
  assert.ok(model.leafletOpenness < 1);
  model.setAlert(null);
  run(11);
  model.hurt();
  run(0.5);
  model.die();
  assert.ok(model.dying);
  let closest = 1;
  let steps = 0;
  while (!model.finished && steps++ < 600) run(STEP, () => (closest = Math.min(closest, model.leafletOpenness)));
  assert.ok(closest < 0.05, "it folds up completely as it dies");
  assert.ok(model.finished, "the defeat animation ends");
  assert.equal(shield(model).visible, false);
  model.dispose();
});

test("defeat mid-shield drops the shield and still finishes", () => {
  const model = new ShyMimosaModel(0);
  const run = runner(model);
  run(0.5);
  model.shelter(3, 11);
  run(0.5);
  model.die();
  run(0.1);
  assert.equal(shield(model).visible, false);
  run(2);
  assert.ok(model.finished);
});

test("settling is deterministic and dispose removes the plant", () => {
  const a = new ShyMimosaModel(1);
  const b = new ShyMimosaModel(1);
  a.setHealth(0.6);
  b.setHealth(0.6);
  a.settle();
  b.settle();
  const pose = (m: ShyMimosaModel) => {
    const values: number[] = [];
    m.root.traverse((o) => values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray(), o.visible ? 1 : 0));
    return values.concat(m.leafletOpenness, m.leafletsLeft);
  };
  assert.deepEqual(pose(a), pose(b));
  const holder = new ShyMimosaModel(0);
  const group = new SkinnedMesh();
  group.add(holder.root);
  assert.equal(holder.root.parent, group);
  holder.dispose();
  assert.equal(holder.root.parent, null, "removed from the scene");
});
