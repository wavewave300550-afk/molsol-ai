import assert from "node:assert/strict";
import { test } from "node:test";
import { type Bone, Box3, Group, Mesh, type Object3D, SkinnedMesh, Vector3 } from "three";
import { ACROBAT, AcrobatModel } from "../src/enemies/species/acrobat.ts";

const DT = 1 / 60;
const HEADING = -Math.PI / 2 + 0.35;
const TIMING = { takeoff: 0.42, air: 0.9, recover: 2.1 };
/** A Seed Blaster leap, as the combat system asks for one (world units). */
const LEAP = { distance: 3.6, height: 2.0 };

/** An Acrobat standing on a lawn group, sized and turned the way the enemy system does it. */
function onLawn() {
  const lawn = new Group();
  const model = new AcrobatModel();
  model.root.scale.setScalar(ACROBAT.fieldScale ?? 1);
  model.root.rotation.y = HEADING;
  lawn.add(model.root);
  let time = 0;
  let distance = 0;
  /** One frame; `before` runs first (where the game would move him). */
  const frame = (before?: () => void) => {
    time += DT;
    distance += ACROBAT.speed * model.stride * DT;
    before?.();
    model.update(DT, time, distance);
  };
  /** Advances `seconds`, walking at his species speed while he has stride. */
  const step = (seconds: number, check?: () => void) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      frame();
      check?.();
    }
  };
  return { lawn, model, step, frame };
}

/** Starts a leap and returns a frame function that carries him along the lane like the game does. */
function leaper(model: AcrobatModel, frame: (before?: () => void) => void) {
  const timeline = model.vault(LEAP.distance, LEAP.height);
  const forward = new Vector3(Math.sin(HEADING), 0, Math.cos(HEADING));
  let vt = 0;
  let carried = true;
  const leapFrame = () => {
    frame(() => {
      vt += DT;
      if (!carried) return;
      const u = Math.min(1, Math.max(0, (vt - timeline.takeoff) / timeline.air));
      model.root.position.copy(forward).multiplyScalar(LEAP.distance * u);
    });
    return vt;
  };
  /** Stop moving him (the game drops the leap when he is defeated). */
  const stop = () => (carried = false);
  return { timeline, leapFrame, stop, progress: () => (vt - timeline.takeoff) / timeline.air };
}

/** World-space bounds of what you can see of him: no hidden (shrunk) parts, no dust or stars. */
function visibleBox(model: AcrobatModel): Box3 {
  (model.root.parent ?? model.root).updateMatrixWorld(true);
  let mesh: SkinnedMesh | null = null;
  model.root.traverse((o) => {
    if (o instanceof SkinnedMesh) mesh = o;
  });
  const skinned = mesh! as SkinnedMesh;
  const index = skinned.geometry.getAttribute("skinIndex");
  const scale = new Vector3();
  const p = new Vector3();
  const box = new Box3();
  const visible = skinned.skeleton.bones.map((bone) => !/^(dust|star|halo)/.test(bone.name) && scale.setFromMatrixScale(bone.matrixWorld).x > 0.01);
  for (let i = 0; i < index.count; i++) {
    if (!visible[index.getX(i)]) continue;
    skinned.getVertexPosition(i, p);
    box.expandByPoint(p.applyMatrix4(skinned.matrixWorld));
  }
  return box;
}

/** Meshes in the lawn that are not part of him (lost pieces lying around). */
function debrisOf(lawn: Group, model: AcrobatModel): Mesh[] {
  return lawn.children.filter((c): c is Mesh => c !== model.root && c instanceof Mesh);
}

function assertFinite(root: Object3D, label: string) {
  root.traverse((o) => {
    for (const n of [...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()]) {
      assert.ok(Number.isFinite(n), `${label}: ${o.name || o.type} has a non-finite transform`);
    }
  });
}

function boneState(model: AcrobatModel): number[] {
  const out: number[] = [];
  model.root.traverse((o) => {
    if ((o as Bone).isBone) out.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
  });
  return out;
}

/** How big his ring of dizzy stars is (0 when hidden). */
function haloScale(model: AcrobatModel): number {
  let halo = 0;
  model.root.traverse((o) => {
    if ((o as Bone).isBone && o.name === "halo") halo = o.scale.x;
  });
  return halo;
}

function skinnedMeshOf(model: AcrobatModel): SkinnedMesh {
  let found: SkinnedMesh | null = null;
  model.root.traverse((o) => {
    if (o instanceof SkinnedMesh) found = o;
  });
  assert.ok(found);
  return found;
}

test("the Acrobat's stats", () => {
  assert.equal(ACROBAT.id, "acrobat");
  assert.equal(ACROBAT.name, "The Acrobat");
  assert.ok(ACROBAT.blurb.length > 20);
  assert.equal(ACROBAT.speed, 0.6);
  assert.equal(ACROBAT.speedJitter, 0.07);
  const fieldScale = ACROBAT.fieldScale ?? 1;
  assert.ok(fieldScale >= 1.1 && fieldScale <= 1.15, `fieldScale ${fieldScale}`);
  assert.equal(ACROBAT.combat.maxHealth, 190);
  assert.deepEqual(ACROBAT.combat.bite, { damage: 20, interval: 1 });
  assert.equal(ACROBAT.combat.reach, 1.0);
  assert.deepEqual(ACROBAT.combat.body, { front: 0.5, back: 0.4, height: 2.7 });
  assert.deepEqual(ACROBAT.vault, { clearance: 1.3 });
  assert.equal(ACROBAT.swallowable, true);
  assert.equal(ACROBAT.rage, undefined);
  assert.ok(ACROBAT.hitVolumes.length > 0);
  assert.ok(ACROBAT.portrait.fov > 0);
  assert.ok(ACROBAT.createModel() instanceof AcrobatModel);
});

test("he is one detailed skinned mesh, sharing geometry but not material", () => {
  const a = new AcrobatModel();
  const b = new AcrobatModel();
  a.settle();
  let meshes = 0;
  let tris = 0;
  a.root.traverse((o) => {
    if (o instanceof Mesh) {
      meshes++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position!.count) / 3;
    }
  });
  assert.equal(meshes, 1);
  assert.ok(tris >= 15000 && tris <= 28000, `${tris} triangles`);
  const meshA = skinnedMeshOf(a);
  const meshB = skinnedMeshOf(b);
  assert.equal(meshA.skeleton.bones.length, 54);
  assert.equal(meshA.geometry, meshB.geometry, "geometry is shared between Acrobats");
  assert.ok(!Array.isArray(meshA.material), "one material");
  assert.notEqual(meshA.material, meshB.material, "each flashes on his own");
  a.dispose();
  b.dispose();
});

test("he is tall and wiry on the lawn, and his hit volume covers him", () => {
  const { model } = onLawn();
  model.settle();
  const box = visibleBox(model);
  const size = box.getSize(new Vector3());
  assert.ok(size.y > 2.5 && size.y < 2.9, `height ${size.y}`);
  assert.ok(size.x < 1.6 && size.z < 1.6, `footprint ${size.x} x ${size.z}`);
  assert.ok(box.min.y > -0.05 && box.min.y < 0.1, `feet at ${box.min.y}`);
  // In his own frame (scale 1): the hit volume spans his shoes to the top of his hat.
  const own = new AcrobatModel();
  own.settle();
  const local = visibleBox(own);
  const hit = ACROBAT.hitVolumes[0]!;
  assert.ok(hit.min.y <= 0.01 && hit.max.y >= local.max.y - 0.1, "hit volume spans feet to hat");
  assert.ok(hit.max.z >= local.max.z - 0.1, "and reaches his curly toes");
  own.dispose();
  model.dispose();
});

test("vault() gives his timeline once; a second leap is refused", () => {
  const { model, step } = onLawn();
  model.settle();
  step(0.5);
  assert.equal(model.vaulting, false);
  assert.deepEqual(model.vault(LEAP.distance, LEAP.height), TIMING);
  assert.equal(model.vaulting, true);
  assert.deepEqual(model.vault(LEAP.distance, LEAP.height), { takeoff: 0, air: 0, recover: 0 });
  step(TIMING.takeoff + TIMING.air + TIMING.recover + 0.5);
  assert.equal(model.vaulting, false);
  assert.deepEqual(model.vault(LEAP.distance, LEAP.height), { takeoff: 0, air: 0, recover: 0 }, "only ever once");
  model.dispose();
});

test("the leap clears the plant, crashes down at the end of the air, and he gets up again", () => {
  const { model, step, frame } = onLawn();
  model.settle();
  step(1);
  const steps: boolean[] = [];
  model.onStep = (_at, stomp) => steps.push(stomp);
  const { timeline, leapFrame } = leaper(model, frame);
  const end = timeline.takeoff + timeline.air + timeline.recover;
  let lowest = Number.POSITIVE_INFINITY;
  let clearMid = Number.POSITIVE_INFINITY;
  let apex = 0;
  let landed: Box3 | null = null;
  for (;;) {
    const vt = leapFrame();
    const box = visibleBox(model);
    const u = (vt - timeline.takeoff) / timeline.air;
    lowest = Math.min(lowest, box.min.y);
    apex = Math.max(apex, box.min.y);
    if (u >= 0.38 && u <= 0.7) clearMid = Math.min(clearMid, box.min.y);
    if (u >= 1 && !landed) landed = box;
    if (vt >= timeline.takeoff) assert.ok(model.stride < 0.05, `stride ${model.stride} at ${vt.toFixed(2)}s`);
    assert.ok(model.targetable, `targetable at ${vt.toFixed(2)}s`);
    if (vt < end - 1e-6) assert.equal(model.vaulting, true);
    else break;
  }
  // High over the plant mid-air, with room to spare at the top.
  assert.ok(clearMid > LEAP.height, `lowest point mid-air ${clearMid.toFixed(2)} vs plant ${LEAP.height}`);
  assert.ok(apex > LEAP.height + 0.5, `apex ${apex.toFixed(2)}`);
  // Flat on the lawn when the air time ends.
  assert.ok(landed, "the air ends");
  assert.ok(landed.min.y < 0.15 && landed.max.y < 1.4, `crashed: ${landed.min.y.toFixed(2)}..${landed.max.y.toFixed(2)}`);
  // Never through the lawn, crawling up included.
  assert.ok(lowest > -0.08, `lowest ${lowest.toFixed(2)}`);
  // A push-off, then the belly-flop thump.
  assert.ok(steps.filter((s) => !s).length >= 2, "push-off footsteps");
  assert.equal(steps.filter((s) => s).length, 1, "one crash");
  frame();
  assert.equal(model.vaulting, false);
  step(1.5);
  assert.ok(model.stride > 0.9, `walking again (${model.stride})`);
  const standing = visibleBox(model);
  assert.ok(standing.max.y > 2.4 && standing.min.y < 0.1, "back on his feet");
  model.dispose();
});

test("hit mid-air: he flinches but flies on, and stays a target", () => {
  const { lawn, model, step, frame } = onLawn();
  model.settle();
  step(1);
  const { timeline, leapFrame, progress } = leaper(model, frame);
  while (progress() < 0.42) leapFrame();
  model.hit();
  let lowest = Number.POSITIVE_INFINITY;
  while (progress() < 0.62) {
    leapFrame();
    assertFinite(lawn, "hit mid-air");
    assert.ok(model.targetable);
    lowest = Math.min(lowest, visibleBox(model).min.y);
  }
  assert.ok(lowest > LEAP.height * 0.85, `still over the plant (${lowest.toFixed(2)})`);
  while (leapFrame() < timeline.takeoff + timeline.air + timeline.recover);
  assert.equal(model.phase, "walking");
  model.dispose();
});

test("defeated mid-air: he falls to the lawn from where he was, lands once, and is gone", () => {
  const { lawn, model, step, frame } = onLawn();
  model.settle();
  step(1);
  const { leapFrame, stop, progress } = leaper(model, frame);
  while (progress() < 0.45) leapFrame();
  const landedAt: Vector3[] = [];
  model.onDefeatLanded = (at) => landedAt.push(at.clone());
  const high = visibleBox(model);
  assert.ok(high.min.y > LEAP.height);
  model.die();
  stop();
  leapFrame();
  const next = visibleBox(model);
  assert.ok(Math.abs(next.max.y - high.max.y) < 0.4 && Math.abs(next.min.y - high.min.y) < 0.4, "no snap to the ground");
  let lowest = Number.POSITIVE_INFINITY;
  let t = 0;
  while (t < 0.7) {
    leapFrame();
    t += DT;
    lowest = Math.min(lowest, visibleBox(model).min.y);
    assertFinite(lawn, "falling");
  }
  assert.ok(lowest < 0.25, `reaches the lawn (${lowest.toFixed(2)})`);
  assert.ok(lowest > -0.1, `but not through it (${lowest.toFixed(2)})`);
  assert.equal(landedAt.length, 1, "one thud");
  step(3, () => assertFinite(lawn, "after"));
  assert.equal(model.phase, "gone");
  assert.equal(landedAt.length, 1);
  model.dispose();
});

test("defeat: a bow, a topple onto his back with stars, then he is gone", () => {
  const { model, step } = onLawn();
  model.settle();
  step(0.5);
  const landed: Vector3[] = [];
  model.onDefeatLanded = (at) => landed.push(at.clone());
  model.die();
  assert.equal(model.phase, "dying");
  step(1.2);
  const flat = visibleBox(model);
  assert.ok(flat.max.y < 1.9 && flat.min.y > -0.1, `toppled: ${flat.min.y.toFixed(2)}..${flat.max.y.toFixed(2)}`);
  assert.ok(haloScale(model) > 0.5, "seeing stars");
  step(3);
  assert.equal(model.phase, "gone");
  assert.equal(landed.length, 1);
  assert.ok(Number.isFinite(landed[0]!.x) && landed[0]!.y < 0.5);
  model.dispose();
});

test("knockback: he reels back, stands dazed under circling stars, then struts on", () => {
  const { lawn, model, step } = onLawn();
  model.settle();
  step(1);
  model.knockback(1.6);
  step(0.2, () => assertFinite(lawn, "reeling"));
  assert.ok(model.stride < 0.2);
  step(0.6, () => assertFinite(lawn, "dazed"));
  assert.ok(haloScale(model) > 0.4, "stars");
  const box = visibleBox(model);
  assert.ok(box.min.y > -0.08 && box.max.y > 2.2, "on his feet");
  step(2.5);
  assert.ok(model.stride > 0.9);
  assert.ok(haloScale(model) < 0.01, "the stars go");
  model.dispose();
});

test("swallowed whole (walking or mid-leap), he flails with finite transforms", () => {
  for (const midLeap of [false, true]) {
    const { lawn, model, step, frame } = onLawn();
    model.settle();
    step(1);
    if (midLeap) {
      const { leapFrame, progress } = leaper(model, frame);
      while (progress() < 0.5) leapFrame();
    }
    model.swallowed();
    assert.equal(model.phase, "dying");
    assert.equal(model.vaulting, false);
    let s = 1;
    step(1, () => {
      // The game pulls and shrinks him.
      s *= 0.98;
      model.root.scale.setScalar((ACROBAT.fieldScale ?? 1) * s);
      assertFinite(lawn, midLeap ? "swallowed mid-leap" : "swallowed");
    });
    model.dispose();
  }
});

test("wear: the hat, a pompom and three scraps of unitard come off, one drop each", () => {
  const { lawn, model, step } = onLawn();
  model.settle();
  const drops: { item: string; at: Vector3 }[] = [];
  model.onDrop = (item, at) => drops.push({ item, at: at.clone() });
  model.setHealth(0.75);
  assert.ok(model.lostPieces.includes("hat"));
  const [hat] = debrisOf(lawn, model);
  assert.ok(hat, "the hat is a separate piece on the lawn");
  const start = hat.position.clone();
  assert.ok(start.y > 2.2, `the hat starts on his head (${start.y})`);
  step(1.5, () => assertFinite(lawn, "hat off"));
  assert.ok(hat.position.y < 0.4, `the hat lands (${hat.position.y})`);
  for (const level of [0.6, 0.45, 0.4, 0.25, 0.15]) {
    model.setHealth(level);
    step(1, () => assertFinite(lawn, `wear ${level}`));
  }
  step(2);
  for (const piece of ["hat", "tearChest", "stacheL", "tearHip", "pomL", "tearKnee"]) {
    assert.ok(model.lostPieces.includes(piece), `lost ${piece}`);
  }
  const count = (item: string) => drops.filter((d) => d.item === item).length;
  assert.equal(count("hat"), 1);
  assert.equal(count("pompom"), 1);
  assert.equal(count("scrap"), 3);
  assert.equal(drops.length, 5);
  assert.ok(drops.every((d) => Number.isFinite(d.at.x) && d.at.y < 0.6));
  step(4);
  assert.equal(debrisOf(lawn, model).length, 0, "the pieces fade away");
  assert.equal(drops.length, 5, "no second touchdowns");
  model.dispose();
});

test("footsteps while he struts", () => {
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
  model.dispose();
});

test("the chomp is timed for the bite, sooner at a faster tempo", () => {
  const { model, step } = onLawn();
  model.settle();
  model.setEating(true);
  step(1);
  const normal = model.bite();
  assert.ok(Math.abs(normal - 0.32) < 1e-9);
  step(1);
  model.tempo = 1.6;
  const quick = model.bite();
  assert.ok(quick < normal, `${quick} vs ${normal}`);
  model.dispose();
});

test("dispose clears his lost pieces off the lawn", () => {
  const { lawn, model, step } = onLawn();
  model.settle();
  model.setHealth(0.2);
  step(0.3);
  assert.ok(debrisOf(lawn, model).length >= 4);
  model.dispose();
  assert.equal(lawn.children.length, 0);
});

test("settle gives the same still pose every time", () => {
  const { model, step, frame } = onLawn();
  model.settle(0.6);
  const first = boneState(model);
  step(2.3);
  // A hit makes him blink and kicks every spring; a leap and a shove leave their marks too.
  model.hit();
  const { progress, leapFrame } = leaper(model, frame);
  while (progress() < 0.5) leapFrame();
  model.root.position.set(0, 0, 0);
  model.settle(0.6);
  const second = boneState(model);
  assert.equal(first.length, second.length);
  for (let i = 0; i < first.length; i++) assert.ok(Math.abs(first[i]! - second[i]!) < 1e-3, `bone value ${i} differs`);
  model.dispose();
});

test("all transforms stay finite through a whole life", () => {
  const { lawn, model, step, frame } = onLawn();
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
  model.setHealth(0.8);
  step(1, check);
  const { timeline, leapFrame, progress } = leaper(model, frame);
  while (progress() < 0.5) {
    leapFrame();
    check();
  }
  model.hit();
  model.setHealth(0.55);
  while (leapFrame() < timeline.takeoff + timeline.air + timeline.recover + 0.1) check();
  model.knockback(1.2);
  step(1.5, check);
  for (const level of [0.45, 0.35, 0.25, 0.1]) {
    model.setHealth(level);
    step(0.7, check);
  }
  model.tempo = 1.4;
  model.setEating(true);
  model.bite();
  step(1, check);
  model.die();
  step(3, check);
  assert.equal(model.phase, "gone");
  model.dispose();
});
