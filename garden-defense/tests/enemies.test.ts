import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Group, type Mesh, SkinnedMesh } from "three";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { DEFAULT_HEADING, EnemySystem } from "../src/enemies/EnemySystem.ts";
import { createEnemyRegistry } from "../src/enemies/index.ts";
import { WANDERER, WandererModel } from "../src/enemies/species/wanderer.ts";

const LANES = [0, 1, 2, 3, 4].map((row) => ({ row, z: -4 + row * 2 }));
const SPAWN_X = 11.2;
const EXIT_X = -10;
const ground = (x: number) => (x > -9 && x < 9 ? 0.62 : 0);

function setup(seed = 1) {
  const events = new EventBus<GameEvents>();
  const layer = new Group();
  const log: string[] = [];
  events.on("enemy:spawned", ({ id, row }) => log.push(`spawned ${id} lane ${row}`));
  events.on("enemy:reachedHouse", ({ id }) => log.push(`house ${id}`));
  events.on("enemy:removed", ({ id }) => log.push(`removed ${id}`));
  let s = seed;
  const random = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const system = new EnemySystem({
    registry: createEnemyRegistry(),
    layer,
    events,
    lanes: LANES,
    spawnX: SPAWN_X,
    exitX: EXIT_X,
    groundHeight: ground,
    random,
  });
  return { system, layer, log };
}

/** Advances the system by `seconds` in steps of `dt`. */
function run(system: EnemySystem, seconds: number, dt: number, start = 0): number {
  let t = start;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    t += dt;
    system.update(dt, t);
  }
  return t;
}

test("the Wanderer is one skinned draw call with a detailed, budgeted mesh", () => {
  const model = new WandererModel();
  let meshes = 0;
  let tris = 0;
  let skinned: SkinnedMesh | null = null;
  model.root.traverse((o) => {
    if ((o as Mesh).isMesh) {
      meshes++;
      const g = (o as Mesh).geometry;
      tris += (g.index ? g.index.count : g.attributes.position!.count) / 3;
      if (o instanceof SkinnedMesh) skinned = o;
    }
  });
  console.log(`wanderer: ${meshes} mesh, ${Math.round(tris)} triangles, ${skinned ? (skinned as SkinnedMesh).skeleton.bones.length : 0} bones`);
  assert.equal(meshes, 1);
  assert.ok(skinned, "skinned for animation");
  assert.ok(tris > 9000, "not a primitive placeholder");
  assert.ok(tris < 26000, "light enough for a crowd on mobile");
});

test("an oversized head on a hunched body, standing on the ground", () => {
  const model = new WandererModel();
  model.settle();
  model.root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model.root, true);
  const height = box.max.y - box.min.y;
  assert.ok(box.min.y > -0.05 && box.min.y < 0.08, `feet on the ground (min y ${box.min.y.toFixed(3)})`);
  assert.ok(height > 2.3 && height < 3.0, `height ${height.toFixed(2)}`);
  // The head (~0.86 tall) is about a third of the whole figure: cartoon proportions.
  assert.ok(0.86 / height > 0.3);
  assert.ok(box.max.x - box.min.x < 1.6, "fits within a lane (2 units wide)");
});

test("walking animates every frame without NaNs and settles from any phase", () => {
  const model = new WandererModel();
  model.rise();
  let bad = false;
  let distance = 0;
  for (let i = 0; i < 600; i++) {
    distance += 0.5 * model.stride * (1 / 60);
    model.update(1 / 60, i / 60, distance);
    model.root.traverse((o) => {
      if (![o.position.x, o.position.y, o.rotation.x, o.rotation.z, o.scale.x].every(Number.isFinite)) bad = true;
    });
  }
  assert.equal(bad, false);
  assert.equal(model.phase, "walking");
  assert.ok(model.stride > 0.95, "has eased into a full stride");
});

test("enemies spawn on the right, in their lane, and rise before walking", () => {
  const { system, log } = setup();
  const e = system.spawn("wanderer", 3)!;
  assert.ok(e);
  assert.equal(e.x, SPAWN_X);
  assert.equal(e.z, LANES[3]!.z);
  assert.equal(e.model.phase, "rising");
  assert.equal(e.model.root.rotation.y, DEFAULT_HEADING);
  run(system, 0.5, 1 / 60);
  assert.equal(e.x, SPAWN_X, "does not move while climbing out");
  run(system, 3, 1 / 60, 0.5);
  assert.equal(e.model.phase, "walking");
  assert.ok(e.x < SPAWN_X);
  assert.deepEqual(log, ["spawned 1 lane 3"]);
});

test("all five lanes are supported and walkers stay on their lane centre", () => {
  const { system } = setup();
  const all = system.spawnEveryLane("wanderer");
  assert.equal(all.length, 5);
  assert.deepEqual(all.map((e) => e.row), [0, 1, 2, 3, 4]);
  for (let i = 0; i < 20 * 30; i++) {
    system.update(1 / 30, i / 30);
    for (const e of system.enemies) {
      assert.equal(e.model.root.position.z, LANES[e.row]!.z, "never drifts off its lane");
    }
  }
  for (const e of system.enemies) assert.ok(e.x < SPAWN_X - 6, "and keeps walking left");
});

test("movement is frame-rate independent", () => {
  const positions = [1 / 144, 1 / 60, 1 / 30, 1 / 12].map((dt) => {
    const { system } = setup(7);
    const e = system.spawn("wanderer", 2)!;
    run(system, 24, dt);
    return e.x;
  });
  const spread = Math.max(...positions) - Math.min(...positions);
  assert.ok(spread < 0.05, `positions after 24 s: ${positions.map((p) => p.toFixed(3)).join(", ")}`);
});

test("random spawns cover every lane and avoid stacking at the spawn point", () => {
  const { system } = setup(3);
  const lanes = new Set<number>();
  for (let i = 0; i < 5; i++) lanes.add(system.spawn("wanderer")!.row);
  assert.equal(lanes.size, 5, "five quick spawns land in five different lanes");
});

test("walkers sink away and are removed after reaching the house end", () => {
  const { system, layer, log } = setup();
  const e = system.spawn("wanderer", 1)!;
  // Walk the whole lawn: ~21 units at ~0.5 units/s, plus rising and sinking.
  let t = 0;
  while (system.enemies.length > 0 && t < 90) t = run(system, 0.5, 1 / 30, t);
  assert.equal(system.enemies.length, 0, "removed");
  assert.equal(layer.children.length, 0, "and taken out of the scene");
  assert.ok(e.x <= EXIT_X + 0.2, `stopped near the left boundary (x ${e.x.toFixed(2)})`);
  assert.deepEqual(log, ["spawned 1 lane 1", "house 1", "removed 1"]);
  assert.ok(t > 30 && t < 60, `crossing took ${t.toFixed(1)} s`);
});

test("unknown species spawn nothing; the species definition is complete", () => {
  const { system } = setup();
  assert.equal(system.spawn("vampire"), null);
  assert.equal(WANDERER.id, "wanderer");
  assert.ok(WANDERER.speed > 0 && WANDERER.hitVolumes.length > 0);
});

test("the face blinks (small eye a beat late) and the jaw chews", () => {
  const model = new WandererModel();
  const m = model as unknown as Record<string, unknown> & { bones: Record<string, { rotation: { x: number } }> };
  model.settle();
  const openBig = m.bones.lidBig!.rotation.x;
  const openSmall = m.bones.lidSmall!.rotation.x;
  m.nextBlink = 0;
  model.update(1 / 60, 0, 0);
  model.update(0.07, 0.07, 0);
  assert.ok(m.bones.lidBig!.rotation.x > openBig + 0.5, "big lid sweeps down");
  assert.ok(m.bones.lidSmall!.rotation.x - openSmall < m.bones.lidBig!.rotation.x - openBig, "small lid lags behind");
  const restJaw = m.bones.jaw!.rotation.x;
  m.nextChew = 0;
  let widest = restJaw;
  for (let i = 0; i < 30; i++) {
    model.update(1 / 60, i / 60, 0);
    widest = Math.max(widest, m.bones.jaw!.rotation.x);
  }
  assert.ok(widest > restJaw + 0.15, "jaw opens while chewing");
});

test("cloth, ear and tie keep moving with secondary motion while walking", () => {
  const model = new WandererModel();
  const m = model as unknown as { bones: Record<string, { rotation: { x: number; z: number } }> };
  const samples: number[] = [];
  let distance = 0;
  for (let i = 0; i < 240; i++) {
    distance += 0.5 / 60;
    model.update(1 / 60, i / 60, distance);
    if (i > 120 && i % 10 === 0) samples.push(m.bones.tie!.rotation.z + m.bones.earBig!.rotation.z);
  }
  const range = Math.max(...samples) - Math.min(...samples);
  assert.ok(range > 0.1, `tie and ear swing (range ${range.toFixed(3)})`);
});
