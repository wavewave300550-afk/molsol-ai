import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Raycaster, Vector3 } from "three";
import { EventBus } from "../src/core/EventBus.ts";
import type { GameEvents } from "../src/core/events.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";
import { createPlantRegistry } from "../src/plants/index.ts";
import { type PlacedPlant, PlantSystem } from "../src/plants/PlantSystem.ts";

function setup(lanes?: { row: number; entry: Vector3 }[]) {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const grid = new GridModel<PlacedPlant>(layout);
  const events = new EventBus<GameEvents>();
  const layer = new Group();
  const log: string[] = [];
  events.on("plant:placed", ({ tile, speciesId }) => log.push(`placed ${speciesId} ${tile.id}`));
  events.on("plant:rejected", ({ tile, reason }) => log.push(`rejected ${tile?.id ?? "-"} ${reason}`));
  events.on("plant:poked", ({ tile }) => log.push(`poked ${tile.id}`));
  let bursts = 0;
  let shadowRequests = 0;
  const system = new PlantSystem({
    layout,
    grid,
    registry: createPlantRegistry(),
    layer,
    events,
    lanes: lanes ?? Array.from({ length: 5 }, (_, row) => ({ row, entry: new Vector3(9, 0.62, layout.laneZ(row)) })),
    burst: () => bursts++,
    requestShadowUpdate: () => shadowRequests++,
  });
  return { layout, grid, system, layer, log, counts: () => ({ bursts, shadowRequests }) };
}

test("planting puts one plant on an empty tile, centred, with a burst of soil", () => {
  const { system, grid, layer, log, counts } = setup();
  const result = system.plant("seed-blaster", { row: 2, col: 3 });
  assert.ok(result.ok);
  assert.equal(system.plants.length, 1);
  assert.equal(grid.get({ row: 2, col: 3 }), result.ok ? result.plant : null);
  assert.ok(layer.children.includes(result.ok ? result.plant.model.root : (null as never)));
  const root = result.ok ? result.plant.model.root : null;
  assert.deepEqual(root?.position.toArray(), [-2, 0.62, 0]);
  assert.deepEqual(log, ["placed seed-blaster r2c3"]);
  assert.equal(counts().bursts, 1);
});

test("a second plant on the same tile is refused and nothing changes", () => {
  const { system, log } = setup();
  system.plant("seed-blaster", { row: 0, col: 0 });
  const again = system.plant("seed-blaster", { row: 0, col: 0 });
  assert.deepEqual(again, { ok: false, reason: "occupied" });
  assert.equal(system.plants.length, 1);
  assert.deepEqual(log, ["placed seed-blaster r0c0", "rejected r0c0 occupied"]);
});

test("off-grid, unknown and unplantable tiles are refused", () => {
  const { system, grid } = setup();
  assert.deepEqual(system.plant("seed-blaster", { row: 9, col: 0 }), { ok: false, reason: "off-grid" });
  assert.deepEqual(system.plant("cactus-cannon", { row: 1, col: 1 }), { ok: false, reason: "unknown-species" });
  grid.tile({ row: 1, col: 1 }).plantable = false;
  assert.deepEqual(system.plant("seed-blaster", { row: 1, col: 1 }), { ok: false, reason: "not-plantable" });
  assert.equal(system.plants.length, 0);
});

test("plants face their lane's enemy entrance", () => {
  const { system } = setup();
  assert.equal(system.facingFor({ row: 2, col: 0 }), 0, "straight down the lane towards +X");
  const r = system.plant("seed-blaster", { row: 4, col: 2 });
  assert.ok(r.ok);
  const pos = new Vector3();
  const dir = new Vector3();
  r.plant.model.getMuzzle(pos, dir);
  assert.ok(dir.x > 0.9 && Math.abs(dir.z) < 0.15, `muzzle points at the entrance: ${dir.toArray()}`);
});

test("facing follows the entrance when it is off to one side", () => {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const { system } = setup([{ row: 0, entry: new Vector3(9, 0.62, layout.laneZ(0) + 9) }]);
  const yaw = system.facingFor({ row: 0, col: 8 });
  // rotation.y = θ maps the model's +X to (cos θ, 0, -sin θ): the entrance is at +X/+Z.
  const forward = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  assert.ok(forward.x > 0 && forward.z > 0.9, `${forward.toArray()}`);
});

test("removing a plant frees its tile", () => {
  const { system, grid, layer } = setup();
  system.plant("seed-blaster", { row: 3, col: 7 });
  const removed = system.remove({ row: 3, col: 7 });
  assert.ok(removed);
  assert.ok(grid.isEmpty({ row: 3, col: 7 }));
  assert.equal(layer.children.length, 0);
  assert.equal(system.remove({ row: 3, col: 7 }), null);
});

test("a pointer ray through a plant's head picks that plant's tile", () => {
  const { system } = setup();
  const r = system.plant("seed-blaster", { row: 2, col: 4 });
  assert.ok(r.ok);
  const head = new Vector3(0.5, 0.62 + 1.2, 0);
  const camera = new Vector3(0, 24, 17);
  const ray = new Raycaster(camera, head.clone().sub(camera).normalize());
  assert.deepEqual(system.pick(ray), { row: 2, col: 4 });
  const miss = new Raycaster(camera, new Vector3(-8, 0.62, -4).sub(camera).normalize());
  assert.equal(system.pick(miss), null);
});

test("poking wiggles a plant and reports it; updates refresh shadows while animating", () => {
  const { system, log, counts } = setup();
  system.plant("seed-blaster", { row: 1, col: 5 });
  assert.equal(system.poke({ row: 1, col: 5 }), true);
  assert.equal(system.poke({ row: 0, col: 0 }), false);
  assert.ok(log.includes("poked r1c5"));
  const before = counts().shadowRequests;
  system.update(1 / 60, 0);
  assert.ok(counts().shadowRequests > before);
});
