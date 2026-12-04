import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Group, type Mesh, type Object3D, SkinnedMesh, Vector3 } from "three";
import { DEVOURING_PITCHER, DevouringPitcherModel } from "../src/plants/species/devouringPitcher.ts";
import { SWALLOW_PULL } from "../src/plants/types.ts";

const S = DEVOURING_PITCHER.fieldScale ?? 1;

/** A fresh model standing on the lawn (at fieldScale), like the plant system places it. */
const onLawn = (variant = 0) => {
  const model = new DevouringPitcherModel(variant);
  model.root.scale.setScalar(S);
  model.root.updateMatrixWorld(true);
  return model;
};

const visibleStats = (model: DevouringPitcherModel) => {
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

const finite = (model: DevouringPitcherModel) => {
  let ok = true;
  model.root.traverse((o: Object3D) => {
    const values = [...o.position.toArray(), ...o.scale.toArray(), ...o.quaternion.toArray()];
    if (!values.every(Number.isFinite)) ok = false;
  });
  const mouth = new Vector3();
  model.getMouth(mouth);
  return ok && mouth.toArray().every(Number.isFinite);
};

/** Steps the model at 60 fps, checking every frame stays finite. */
const run = (model: DevouringPitcherModel, seconds: number, clock: { t: number }, each?: (t: number) => void) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    clock.t += 1 / 60;
    each?.(clock.t);
    model.update(1 / 60, clock.t);
    assert.ok(finite(model), `finite transforms at t=${clock.t.toFixed(2)}`);
  }
};

/** Precise (skinned) bounds of everything, on the lawn. */
const bounds = (model: DevouringPitcherModel) => {
  model.root.updateMatrixWorld(true);
  return new Box3().setFromObject(model.root, true);
};

type DamageUniforms = Record<"uChip" | "uSpots" | "uWrinkle" | "uDroop" | "uBrown", { value: number }>;
const damage = (model: DevouringPitcherModel) => ((model.root.getObjectByName("plant") as Mesh).material as unknown as { damage?: DamageUniforms }).damage;

/** A small zombie's chest, a little over a tile ahead in the lane. */
const ZOMBIE = new Vector3(2.2, 1.0, 0);

test("Devouring Pitcher: 150 energy, 12 s card, 180 health, swallows within 2.4 and digests for 26 s", () => {
  assert.equal(DEVOURING_PITCHER.id, "devouring-pitcher");
  assert.equal(DEVOURING_PITCHER.name, "Devouring Pitcher");
  assert.ok(DEVOURING_PITCHER.blurb.length > 10);
  assert.deepEqual(DEVOURING_PITCHER.seed, { cost: 150, cooldown: 12 });
  assert.equal(DEVOURING_PITCHER.combat.maxHealth, 180);
  assert.deepEqual(DEVOURING_PITCHER.combat.devour, { range: 2.4, digest: 26 });
  assert.equal(DEVOURING_PITCHER.combat.attack, undefined, "it never shoots");
  assert.equal(DEVOURING_PITCHER.combat.burst, undefined);
  assert.equal(DEVOURING_PITCHER.combat.reflect, undefined);
  assert.equal(DEVOURING_PITCHER.combat.shield, undefined);
  assert.equal(DEVOURING_PITCHER.production, undefined);
  assert.ok(DEVOURING_PITCHER.hitVolumes.length > 0);
  assert.ok(DEVOURING_PITCHER.createModel() instanceof DevouringPitcherModel);
});

test("the model is a detailed, skinned character on a draw-call budget", () => {
  const model = new DevouringPitcherModel(0);
  const { tris, meshes } = visibleStats(model);
  console.log(`devouring pitcher: ${meshes} meshes, ${Math.round(tris)} triangles`);
  assert.ok(tris >= 8000, "not a primitive placeholder");
  assert.ok(tris <= 24000, "light enough to fill a lawn on a phone");
  assert.ok(meshes <= 8, "eight draw calls or fewer per plant");
  const names = new Set<string>();
  model.root.traverse((o) => names.add(o.name));
  for (const part of ["soil", "plant", "eyes", "pupils", "lids", "pitcher", "lid", "rim", "face", "mouth", "bubbles", "puff", "leftover"]) assert.ok(names.has(part), `has ${part}`);
  let skinned = 0;
  model.root.traverse((o) => (skinned += o instanceof SkinnedMesh ? 1 : 0));
  assert.equal(skinned, 1, "urn, lid, tendril and leaves bend together on one skeleton");
  // The extras only draw while they are needed, and even then the budget holds.
  const clock = { t: 0 };
  model.devour(ZOMBIE);
  run(model, 4, clock);
  model.setDigestion(0.8);
  run(model, 1, clock);
  assert.ok(model.root.getObjectByName("bubbles")!.visible, "bubbles burble while it digests");
  assert.ok(visibleStats(model).meshes <= 8);
  model.setDigestion(0);
  model.burp();
  run(model, 0.5, clock);
  assert.ok(model.root.getObjectByName("puff")!.visible && model.root.getObjectByName("leftover")!.visible, "the burp's puff and leftover");
  assert.ok(visibleStats(model).meshes <= 8);
  model.dispose();
});

test("plants share geometry, so a full lawn does not duplicate buffers", () => {
  const a = new DevouringPitcherModel(0);
  const b = new DevouringPitcherModel(2);
  const buffers = (m: DevouringPitcherModel) => {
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

test("it fits its tile, stands at a readable height, and `front` is its measured front", () => {
  const model = onLawn(1);
  const box = bounds(model);
  console.log(`devouring pitcher bounds: ${box.min.toArray().map((v) => v.toFixed(2))} → ${box.max.toArray().map((v) => v.toFixed(2))}`);
  assert.ok(box.min.y > -0.06, `nothing sinks below the soil (${box.min.y.toFixed(2)})`);
  assert.ok(box.max.y >= 1.3 && box.max.y <= 2.0, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.2, `footprint ${v.toFixed(2)} stays on its tile`);
  assert.ok(Math.abs(box.max.x - DEVOURING_PITCHER.combat.front) < 0.05, `front ${DEVOURING_PITCHER.combat.front} vs measured ${box.max.x.toFixed(3)}`);
});

test("the mouth is the opening at the top of the urn", () => {
  const model = onLawn(0);
  const mouth = new Vector3();
  assert.ok(model.getMouth(mouth));
  assert.ok(mouth.y > 0.8 && mouth.y < 1.4, `mouth height ${mouth.y.toFixed(2)}`);
  assert.ok(Math.hypot(mouth.x, mouth.z) < 0.3, "over the urn, not off to one side");
  // Just inside the rim.
  const rim = new Vector3();
  model.root.getObjectByName("rim")!.getWorldPosition(rim);
  assert.ok(mouth.distanceTo(rim) < 0.1, `mouth ${mouth.distanceTo(rim).toFixed(3)} from the rim's centre`);
  const position = new Vector3();
  const direction = new Vector3();
  assert.ok(model.getMuzzle(position, direction), "bite effects land on the mouth too");
  assert.ok(position.distanceTo(mouth) < 1e-6);
});

test("devour: it dives out over the zombie in time for the pull, then slams shut and flies home", () => {
  const model = onLawn(0);
  const clock = { t: 0 };
  run(model, 0.5, clock);
  model.setAlert(ZOMBIE);
  run(model, 0.5, clock, () => model.setAlert(ZOMBIE));
  const reach = model.devour(ZOMBIE);
  assert.ok(reach > 0.2 && reach < 0.8, `reach ${reach}`);
  assert.equal(model.devour(ZOMBIE), 0, "one zombie at a time");
  run(model, reach, clock);
  const mouth = new Vector3();
  model.getMouth(mouth);
  console.log(`mouth over the zombie: ${mouth.toArray().map((v) => v.toFixed(2))} (target ${ZOMBIE.toArray()})`);
  assert.ok(mouth.distanceTo(ZOMBIE) < 0.7, `mouth reaches the zombie (${mouth.distanceTo(ZOMBIE).toFixed(2)} away)`);
  assert.ok(mouth.y > ZOMBIE.y, "and hangs over it");
  // It holds still while the zombie is pulled in...
  const before = mouth.clone();
  run(model, SWALLOW_PULL * 0.75, clock);
  model.getMouth(mouth);
  assert.ok(mouth.distanceTo(before) < 0.1, "the mouth holds over the zombie during the pull");
  // ...then the lid slams and it springs home.
  const lidOpen = model.root.getObjectByName("lid")!.quaternion.clone();
  run(model, SWALLOW_PULL * 0.25 + 0.15, clock);
  assert.ok(model.root.getObjectByName("lid")!.quaternion.angleTo(lidOpen) > 1.2, "the lid snaps shut");
  run(model, 0.8, clock);
  model.getMouth(mouth);
  assert.ok(mouth.x < 0.4 && mouth.y < 1.4, `back home (${mouth.toArray().map((v) => v.toFixed(2))})`);
  model.dispose();
});

test("a whole meal: devour → chew → digest 26 s (swollen, busy) → burp with a leftover → hungry again", () => {
  const model = onLawn(2);
  const clock = { t: 0 };
  model.playPlanting();
  run(model, 2.5, clock);
  assert.ok(model.ready);
  // The belly is the body rings' girth (the leaves dominate the overall bounds).
  const girth = () => Math.max(...[1, 2, 3, 4, 5].map((i) => model.root.getObjectByName(`bone-${i}`)!.scale.x));
  const lean = girth();
  for (let meal = 0; meal < 2; meal++) {
    model.setAlert(ZOMBIE);
    const reach = model.devour(ZOMBIE);
    assert.ok(reach > 0, `meal ${meal}: it can swallow`);
    run(model, reach + SWALLOW_PULL, clock);
    model.setAlert(null);
    // Chewing: big munches and gulps.
    run(model, 2.4, clock);
    // Digestion, 1 → 0 over 26 s, as the game reports it.
    let swollen = 0;
    let bubbled = false;
    const start = clock.t;
    run(model, 26, clock, (t) => {
      model.setDigestion(Math.max(0, 1 - (t - start) / 26));
      if (t - start > 3 && t - start < 6) {
        swollen = Math.max(swollen, girth() - lean);
        bubbled ||= model.root.getObjectByName("bubbles")!.visible;
      }
    });
    assert.ok(swollen > 0.15, `a swollen belly while digesting (+${swollen.toFixed(2)})`);
    assert.ok(bubbled, "gurgle bubbles");
    assert.equal(model.devour(ZOMBIE), 0, "still busy");
    const burp = model.burp();
    assert.ok(burp > 0.6 && burp < 2.5, `burp ${burp}`);
    let leftover = false;
    let puff = false;
    run(model, burp + 0.1, clock, () => {
      leftover ||= model.root.getObjectByName("leftover")!.visible;
      puff ||= model.root.getObjectByName("puff")!.visible;
    });
    assert.ok(leftover && puff, "a puff of burp and a leftover pop out");
    assert.equal(model.root.getObjectByName("leftover")!.visible, false, "the leftover is gone again");
    assert.equal(model.root.getObjectByName("bubbles")!.visible, false);
    assert.ok(model.ready);
  }
  assert.ok(model.devour(ZOMBIE) > 0, "hungry again");
  model.dispose();
});

test("planting, idling, alert, poking, hurting, every damage level and defeat keep finite transforms", () => {
  const model = onLawn(1);
  const clock = { t: 0 };
  model.playPlanting();
  assert.ok(model.isAnimating && !model.ready, "sprouting");
  run(model, 0.8, clock);
  assert.ok(!model.ready);
  run(model, 3, clock);
  assert.ok(model.ready, "grown");
  assert.equal(model.isAnimating, false, "growth settles");
  run(model, 12, clock);
  model.setAlert(ZOMBIE);
  run(model, 2, clock, () => model.setAlert(ZOMBIE));
  model.setAlert(null);
  model.poke();
  assert.ok(model.isAnimating, "a poke wobbles it");
  run(model, 1.2, clock);
  // Bitten while digesting: it can't fight back, but it still flinches and wilts.
  model.devour(ZOMBIE);
  run(model, 3.5, clock);
  for (const health of [0.8, 0.6, 0.4, 0.2, 0.05]) {
    model.setHealth(health);
    model.hurt();
    run(model, 0.6, clock, (t) => model.setDigestion(Math.max(0, 0.9 - t * 0.01)));
  }
  model.die();
  assert.ok(model.dying);
  assert.equal(model.devour(ZOMBIE), 0, "a dying plant cannot swallow");
  let steps = 0;
  while (!model.finished && steps++ < 600) run(model, 1 / 60, clock);
  assert.ok(model.finished, "the defeat animation ends");
  const box = bounds(model);
  assert.ok(box.max.y < 1.0, `slumped and sunk into the soil (top ${box.max.y.toFixed(2)})`);
  model.dispose();
});

test("damage shows on the model, more with every bite", () => {
  const material = (model: DevouringPitcherModel) => (model.root.getObjectByName("plant") as Mesh).material;
  const shared = material(onLawn(0));
  assert.equal(material(onLawn(3)), shared, "healthy plants share one material");
  const levels = [1, 0.75, 0.5, 0.25, 0.05].map((health) => {
    const model = onLawn(0);
    model.setHealth(health);
    model.settle();
    assert.ok(finite(model));
    assert.equal(material(model) === shared, health === 1, "only a damaged plant gets its own material");
    const d = damage(model)!;
    return { chip: d.uChip.value, spots: d.uSpots.value, brown: d.uBrown.value, droop: d.uDroop.value, wrinkle: d.uWrinkle.value };
  });
  assert.deepEqual(levels[0], { chip: 0, spots: 0, brown: 0, droop: 0, wrinkle: 0 }, "a healthy plant is unblemished");
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1]!;
    const b = levels[i]!;
    assert.ok(b.chip > a.chip && b.spots > a.spots && b.brown > a.brown && b.droop >= a.droop && b.wrinkle >= a.wrinkle, `progressive damage ${JSON.stringify(levels)}`);
  }
  // Bites show gradually over time too.
  const model = onLawn(1);
  model.setHealth(0.3);
  const clock = { t: 0 };
  run(model, 0.1, clock);
  const early = damage(model)!.uChip.value;
  run(model, 3, clock);
  assert.ok(damage(model)!.uChip.value > early + 0.2, "wilting deepens after a bite");
});

test("settling is deterministic and dispose removes the plant", () => {
  const a = new DevouringPitcherModel(1);
  const b = new DevouringPitcherModel(1);
  a.setHealth(0.6);
  b.setHealth(0.6);
  a.settle();
  b.settle();
  const pose = (m: DevouringPitcherModel) => {
    const values: number[] = [];
    m.root.traverse((o) => values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()));
    return values;
  };
  assert.deepEqual(pose(a), pose(b));
  const holder = new DevouringPitcherModel(0);
  const group = new Group();
  group.add(holder.root);
  assert.equal(holder.root.parent, group);
  holder.dispose();
  assert.equal(holder.root.parent, null, "removed from the scene");
});
