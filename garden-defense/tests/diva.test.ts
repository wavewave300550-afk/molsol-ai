import assert from "node:assert/strict";
import { test } from "node:test";
import { type Bone, Box3, Group, Mesh, type Object3D, SkinnedMesh, Vector3 } from "three";
import { DIVA, DivaModel } from "../src/enemies/species/diva.ts";

const DT = 1 / 60;
const HEADING = -Math.PI / 2 + 0.35;

/** A Diva standing on a lawn group, sized and turned the way the enemy system does it. */
function onLawn() {
  const lawn = new Group();
  const model = new DivaModel();
  model.root.scale.setScalar(DIVA.fieldScale ?? 1);
  model.root.rotation.y = HEADING;
  lawn.add(model.root);
  let time = 0;
  let distance = 0;
  /** Advances `seconds`, walking at her species speed while she has stride. */
  const step = (seconds: number, check?: () => void) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      time += DT;
      distance += DIVA.speed * (model.enraged ? DIVA.rage!.speed : 1) * model.stride * DT;
      model.update(DT, time, distance);
      check?.();
    }
  };
  return { lawn, model, step };
}

/** Meshes in the lawn that are not part of her (lost pieces lying around). */
function debrisOf(lawn: Group, model: DivaModel): Mesh[] {
  return lawn.children.filter((c): c is Mesh => c !== model.root && c instanceof Mesh);
}

function assertFinite(root: Object3D, label: string) {
  root.traverse((o) => {
    for (const n of [...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()]) {
      assert.ok(Number.isFinite(n), `${label}: ${o.name || o.type} has a non-finite transform`);
    }
  });
}

function boneState(model: DivaModel): number[] {
  const out: number[] = [];
  model.root.traverse((o) => {
    if ((o as Bone).isBone) out.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
  });
  return out;
}

test("the Diva's stats", () => {
  assert.equal(DIVA.id, "diva");
  assert.equal(DIVA.name, "The Diva");
  assert.ok(DIVA.blurb.length > 20);
  assert.equal(DIVA.speed, 0.46);
  assert.equal(DIVA.speedJitter, 0.06);
  assert.ok(Math.abs((DIVA.fieldScale ?? 1) - 1.15) < 0.051);
  assert.equal(DIVA.combat.maxHealth, 360);
  assert.deepEqual(DIVA.combat.bite, { damage: 20, interval: 1 });
  assert.ok(DIVA.combat.reach > 1 && DIVA.combat.reach < 1.5);
  assert.equal(DIVA.combat.body.front, 0.5);
  assert.equal(DIVA.combat.body.back, 0.4);
  assert.ok(Math.abs(DIVA.combat.body.height - 2.8) < 0.3);
  assert.deepEqual(DIVA.rage, { threshold: 0.5, speed: 2.5, biteInterval: 0.7 });
  assert.ok(DIVA.hitVolumes.length > 0);
  assert.ok(DIVA.createModel() instanceof DivaModel);
});

test("she is one detailed skinned mesh", () => {
  const model = DIVA.createModel();
  model.settle();
  let meshes = 0;
  let skinned = 0;
  let tris = 0;
  model.root.traverse((o) => {
    if (o instanceof Mesh) {
      meshes++;
      if (o instanceof SkinnedMesh) skinned++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position!.count) / 3;
    }
  });
  assert.ok(meshes >= 1 && meshes <= 4, `${meshes} meshes`);
  assert.equal(skinned, 1);
  assert.ok(tris >= 15000 && tris <= 28000, `${tris} triangles`);
  model.dispose();
});

test("she is tall and slim on the lawn, and her hit volume covers her", () => {
  const { model } = onLawn();
  model.settle();
  model.root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model.root, true);
  const size = box.getSize(new Vector3());
  // A head taller than a tile is wide (wig included), but still fits her lane.
  assert.ok(size.y > 2.8 && size.y < 3.8, `height ${size.y}`);
  assert.ok(size.x < 1.8 && size.z < 1.8, `footprint ${size.x} x ${size.z}`);
  assert.ok(box.min.y > -0.05 && box.min.y < 0.1, `feet at ${box.min.y}`);
  const local = new Box3().setFromObject(DIVA.createModel().root, true);
  const hit = DIVA.hitVolumes[0]!;
  assert.ok(hit.min.y <= 0.01 && hit.max.y >= local.max.y - 0.1, "hit volume spans feet to wig");
  model.dispose();
});

test("rage: a standing tantrum, then she marches on; only once", () => {
  const { model, step } = onLawn();
  model.settle();
  step(1);
  assert.ok(model.stride > 0.9);
  assert.equal(model.enraged, false);
  const tantrum = model.enrage();
  assert.ok(tantrum > 1.2 && tantrum < 2, `tantrum ${tantrum}`);
  assert.equal(model.enraged, true);
  assert.equal(model.throwingTantrum, true);
  step(0.6);
  assert.ok(model.stride < 0.05, `stride ${model.stride} during the tantrum`);
  assert.equal(model.enrage(), 0);
  step(tantrum - 0.6 + 1.2);
  assert.equal(model.throwingTantrum, false);
  assert.equal(model.enraged, true);
  assert.ok(model.stride > 0.9, `stride ${model.stride} after the tantrum`);
  model.dispose();
});

test("the wig flies off, lands on the lawn, lies there, then fades away", () => {
  const { lawn, model, step } = onLawn();
  model.settle();
  step(0.5);
  const drops: { item: string; at: Vector3 }[] = [];
  model.onDrop = (item, at) => drops.push({ item, at: at.clone() });
  assert.equal(model.wigLost, false);
  assert.equal(debrisOf(lawn, model).length, 0);
  model.enrage();
  assert.equal(model.wigLost, true);
  const [wig] = debrisOf(lawn, model);
  assert.ok(wig, "the wig is a separate piece on the lawn");
  const start = wig.position.clone();
  assert.ok(start.y > 2.4, `wig starts on her head (${start.y})`);
  let highest = start.y;
  step(2.8, () => (highest = Math.max(highest, wig.position.y)));
  assert.ok(highest > start.y + 0.4, "it flies up");
  const flat = Math.hypot(wig.position.x - start.x, wig.position.z - start.z);
  assert.ok(flat > 0.3, "and away from her");
  assert.ok(wig.position.y < 0.6, `it rests on the lawn (${wig.position.y})`);
  const resting = wig.position.clone();
  step(0.5);
  assert.ok(wig.position.distanceTo(resting) < 0.02, "and lies still");
  assert.ok(wig.parent === lawn, "for a few seconds");
  const wigDrops = drops.filter((d) => d.item === "wig");
  assert.equal(wigDrops.length, 1, "one flump when it first touches down");
  assert.ok(wigDrops[0]!.at.y < 0.6 && Number.isFinite(wigDrops[0]!.at.x));
  step(3);
  assert.equal(wig.parent, null, "then it is gone");
  assert.equal(drops.filter((d) => d.item === "wig").length, 1, "never another flump");
  model.dispose();
});

test("wear sheds her accessories (never the wig) with one drop each", () => {
  const { lawn, model, step } = onLawn();
  model.settle();
  const drops: string[] = [];
  model.onDrop = (item) => drops.push(item);
  model.setHealth(0.7);
  step(1);
  model.setHealth(0.35);
  step(1);
  model.setHealth(0.15);
  step(0.2);
  assert.ok(debrisOf(lawn, model).length > 0);
  step(2.5);
  for (const piece of ["bag", "lensL", "heelR"]) {
    assert.ok(model.lostPieces.includes(piece), `lost the ${piece}`);
    assert.equal(drops.filter((d) => d === piece).length, 1, `one drop for the ${piece}`);
  }
  assert.equal(model.wigLost, false);
  assert.ok(!drops.includes("wig"));
  model.dispose();
});

test("footsteps while she walks; stomps in the tantrum", () => {
  const { model, step } = onLawn();
  model.settle();
  const steps: boolean[] = [];
  model.onStep = (at, stomp) => {
    assert.ok(Number.isFinite(at.x) && Number.isFinite(at.z));
    steps.push(stomp);
  };
  step(3);
  assert.ok(steps.length >= 2, `${steps.length} footsteps`);
  assert.ok(steps.every((s) => !s));
  steps.length = 0;
  const tantrum = model.enrage();
  step(tantrum);
  const stomps = steps.filter((s) => s).length;
  assert.ok(stomps >= 3 && stomps <= 4, `${stomps} stomps`);
  model.dispose();
});

test("a faster tempo brings the chomp sooner", () => {
  const { model, step } = onLawn();
  model.settle();
  model.setEating(true);
  step(1);
  const normal = model.bite();
  step(1);
  model.tempo = 1.6;
  const quick = model.bite();
  assert.ok(normal > 0.1 && quick < normal, `${quick} vs ${normal}`);
  model.dispose();
});

test("defeat: a faint that lands once, then she is gone", () => {
  const { model, step } = onLawn();
  model.settle();
  step(0.5);
  const landed: Vector3[] = [];
  model.onDefeatLanded = (at) => landed.push(at.clone());
  model.die();
  assert.equal(model.phase, "dying");
  step(4);
  assert.equal(model.phase, "gone");
  assert.equal(landed.length, 1);
  assert.ok(Number.isFinite(landed[0]!.x) && landed[0]!.y < 0.5);
  model.dispose();
});

test("dispose clears her lost pieces off the lawn", () => {
  const { lawn, model, step } = onLawn();
  model.settle();
  model.setHealth(0.4);
  model.enrage();
  step(0.4);
  assert.ok(debrisOf(lawn, model).length >= 2);
  model.dispose();
  assert.equal(lawn.children.length, 0);
});

test("settle gives the same still pose every time, never mid-blink", () => {
  const { model, step } = onLawn();
  model.settle(0.6);
  const first = boneState(model);
  step(2.3);
  // A hit makes her blink and kicks every spring; settling must not freeze any of that.
  model.hit();
  step(0.05);
  model.settle(0.6);
  const second = boneState(model);
  assert.equal(first.length, second.length);
  for (let i = 0; i < first.length; i++) assert.ok(Math.abs(first[i]! - second[i]!) < 1e-3, `bone value ${i} differs`);
  model.dispose();
});

test("all transforms stay finite through a whole life", () => {
  const { lawn, model, step } = onLawn();
  const check = () => assertFinite(lawn, "lawn");
  model.rise();
  step(2, check);
  model.setEating(true);
  step(0.5, check);
  for (let i = 0; i < 3; i++) {
    model.bite();
    model.hit();
    step(0.6, check);
  }
  model.setEating(false);
  model.setHealth(0.6);
  step(1, check);
  model.setHealth(0.5);
  model.enrage();
  model.tempo = 1.4;
  step(3, check);
  model.setEating(true);
  model.bite();
  step(1, check);
  model.setHealth(0.1);
  model.die();
  step(3, check);
  assert.equal(model.phase, "gone");
  model.dispose();
});
